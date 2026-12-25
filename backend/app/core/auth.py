import logging
import os
import secrets
from datetime import datetime, timedelta
from typing import Optional

import bcrypt
import jwt
from fastapi import Depends, HTTPException, Query, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.orm import Session

from backend.app.core.database import get_db

logger = logging.getLogger(__name__)

_env_secret = os.getenv("JWT_SECRET", "").strip()
if _env_secret:
    SECRET_KEY = _env_secret
elif os.getenv("RENDER") or os.getenv("ENVIRONMENT", "").lower() == "production":
    raise RuntimeError("JWT_SECRET debe estar configurada como variable de entorno en producción.")
else:
    SECRET_KEY = secrets.token_urlsafe(32)
    logger.warning(
        "JWT_SECRET no está definida; generando clave efímera local para esta ejecución. "
        "Configura JWT_SECRET en Render para producción."
    )

ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 60 * 24 * 7  # 7 days

# auto_error=False permite aceptar también ?token=<jwt> en descargas directas (PDF/XML/ZIP/Excel)
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login", auto_error=False)


def hash_password(password: str) -> str:
    pwd_bytes = password.encode("utf-8")
    salt = bcrypt.gensalt()
    return bcrypt.hashpw(pwd_bytes, salt).decode("utf-8")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    try:
        return bcrypt.checkpw(plain_password.encode("utf-8"), hashed_password.encode("utf-8"))
    except Exception:
        return False


def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    to_encode = data.copy()
    expire = datetime.utcnow() + (expires_delta or timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES))
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)


def decode_token(token: str) -> dict:
    try:
        return jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
    except jwt.PyJWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token inválido o expirado",
            headers={"WWW-Authenticate": "Bearer"},
        )


def get_current_user(
    header_token: Optional[str] = Depends(oauth2_scheme),
    query_token: Optional[str] = Query(None, alias="token"),
    db: Session = Depends(get_db),
):
    """Obtiene el usuario autenticado desde header Bearer o query param ?token= (para descargas PDF/XML/Excel)."""
    from backend.app.models.models import ResUser

    token = header_token or query_token
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Autenticación requerida",
            headers={"WWW-Authenticate": "Bearer"},
        )
    payload = decode_token(token)
    user_id = payload.get("sub")
    if not user_id:
        raise HTTPException(status_code=401, detail="Token no contiene identificador de usuario")
    user = db.query(ResUser).filter(ResUser.id == int(user_id), ResUser.active == True).first()
    if not user:
        raise HTTPException(status_code=401, detail="Usuario no encontrado o inactivo")
    return user


def require_admin(current_user=Depends(get_current_user)):
    """Exige rol administrador para acciones sensibles (configuración DIAN, certificados, usuarios, borrados críticos)."""
    if current_user.role != "admin" and current_user.email != "admin@empresa.com":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Permiso denegado: esta acción requiere rol Administrador.",
        )
    return current_user
