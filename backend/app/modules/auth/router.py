from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy.orm import Session
from backend.app.core.database import get_db
from backend.app.core.auth import (
    hash_password,
    verify_password,
    create_access_token,
    get_current_user,
    require_admin,
)
from backend.app.models.models import ResUser

router = APIRouter(prefix="/auth", tags=["Autenticación"])


class LoginRequest(BaseModel):
    email: str
    password: str


class UserOut(BaseModel):
    id: int
    name: str
    email: str
    role: str
    city: Optional[str] = None
    avatar_color: Optional[str] = "bg-indigo-600"
    active: bool

    class Config:
        from_attributes = True


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class CreateUserRequest(BaseModel):
    name: str
    email: str
    password: str
    role: str = "employee"
    city: Optional[str] = None


class UpdateUserRequest(BaseModel):
    name: Optional[str] = None
    role: Optional[str] = None
    city: Optional[str] = None
    active: Optional[bool] = None
    password: Optional[str] = None


class UpdateProfileRequest(BaseModel):
    name: Optional[str] = None
    city: Optional[str] = None


class UpdateCityRequest(BaseModel):
    city: str


@router.post("/login", response_model=LoginResponse)
def login(creds: LoginRequest, db: Session = Depends(get_db)):
    user = db.query(ResUser).filter(ResUser.email == creds.email).first()
    if not user or not verify_password(creds.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Credenciales incorrectas (correo o contraseña errónea)"
        )
    if not user.active:
        raise HTTPException(status_code=403, detail="Usuario desactivado")

    # Normalizar únicamente cuentas seed por defecto, respetando nombres de empleados reales
    if user.email == "admin@empresa.com" and user.name != "Administrador":
        user.name = "Administrador"
        user.city = user.city or "Bucaramanga (Sede Principal)"
        db.commit()
        db.refresh(user)
    elif user.email == "empleado@empresa.com" and user.name != "Usuario":
        user.name = "Usuario"
        user.city = user.city or "El Centro, Barrancabermeja"
        db.commit()
        db.refresh(user)

    token = create_access_token({"sub": str(user.id), "role": user.role, "email": user.email})
    return LoginResponse(
        access_token=token,
        user=UserOut.model_validate(user)
    )


@router.get("/me", response_model=UserOut)
def get_me(current_user: ResUser = Depends(get_current_user), db: Session = Depends(get_db)):
    if current_user.email == "admin@empresa.com" and current_user.name != "Administrador":
        current_user.name = "Administrador"
        current_user.city = current_user.city or "Bucaramanga (Sede Principal)"
        db.commit()
        db.refresh(current_user)
    elif current_user.email == "empleado@empresa.com" and current_user.name != "Usuario":
        current_user.name = "Usuario"
        current_user.city = current_user.city or "El Centro, Barrancabermeja"
        db.commit()
        db.refresh(current_user)
    return current_user


@router.put("/me", response_model=UserOut)
def update_me(profile_in: UpdateProfileRequest, current_user: ResUser = Depends(get_current_user), db: Session = Depends(get_db)):
    if profile_in.name is not None:
        current_user.name = profile_in.name
    if profile_in.city is not None:
        current_user.city = profile_in.city
    db.commit()
    db.refresh(current_user)
    return current_user


@router.put("/me/city")
def update_my_city(
    city_in: UpdateCityRequest,
    current_user: ResUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    current_user.city = city_in.city
    db.commit()
    db.refresh(current_user)
    return {"user": UserOut.model_validate(current_user)}


@router.get("/users", response_model=List[UserOut])
def list_users(db: Session = Depends(get_db), _admin: ResUser = Depends(require_admin)):
    return db.query(ResUser).order_by(ResUser.id.asc()).all()


@router.post("/users", response_model=UserOut)
def create_user(
    user_in: CreateUserRequest,
    db: Session = Depends(get_db),
    _admin: ResUser = Depends(require_admin),
):
    clean_email = user_in.email.strip().lower()
    existing = db.query(ResUser).filter(ResUser.email == clean_email).first()
    if existing:
        raise HTTPException(status_code=400, detail="Ya existe un usuario con este correo electrónico")
    if len(user_in.password or "") < 6:
        raise HTTPException(status_code=400, detail="La contraseña debe tener al menos 6 caracteres")

    colors = ["bg-slate-700", "bg-[#0f5f73]", "bg-emerald-700", "bg-amber-700"]
    import random
    new_user = ResUser(
        name=user_in.name.strip(),
        email=clean_email,
        hashed_password=hash_password(user_in.password),
        role="admin" if user_in.role == "admin" else "employee",
        city=user_in.city or "Bucaramanga (Sede Principal)",
        avatar_color=random.choice(colors),
        active=True,
    )
    db.add(new_user)
    db.commit()
    db.refresh(new_user)
    return new_user


@router.put("/users/{user_id}", response_model=UserOut)
def update_user(
    user_id: int,
    user_in: UpdateUserRequest,
    db: Session = Depends(get_db),
    current_admin: ResUser = Depends(require_admin),
):
    target = db.query(ResUser).filter(ResUser.id == user_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")
    if user_in.active is False and target.id == current_admin.id:
        raise HTTPException(status_code=400, detail="No puedes desactivar tu propia cuenta de administrador")

    if user_in.name is not None and user_in.name.strip():
        target.name = user_in.name.strip()
    if user_in.role in ("admin", "employee"):
        target.role = user_in.role
    if user_in.city is not None:
        target.city = user_in.city
    if user_in.active is not None:
        target.active = user_in.active
    if user_in.password:
        if len(user_in.password) < 6:
            raise HTTPException(status_code=400, detail="La contraseña debe tener al menos 6 caracteres")
        target.hashed_password = hash_password(user_in.password)

    db.commit()
    db.refresh(target)
    return target
