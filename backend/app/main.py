import os
from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from backend.app.core.auth import get_current_user
from backend.app.core.database import engine, Base, apply_migrations
from backend.app.models.models import *
from backend.app.modules.contacts.router import router as contacts_router
from backend.app.modules.inventory.router import router as inventory_router
from backend.app.modules.sales.router import router as sales_router
from backend.app.modules.invoicing.router import router as invoicing_router
from backend.app.modules.dashboard.router import router as dashboard_router
from backend.app.modules.auth.router import router as auth_router

# Create DB tables & apply column migrations automatically
Base.metadata.create_all(bind=engine)
apply_migrations()

app = FastAPI(
    title="Grupo Soluciones ERP API",
    description="Backend modular para ERP (Ventas, Inventario, Facturación Electrónica DIAN, Contactos)",
    version="2.5.0"
)

# CORS restringido a orígenes autorizados (configurable via variable de entorno CORS_ORIGINS)
default_origins = (
    "https://erp-odoo-frontend.onrender.com,"
    "http://localhost:5173,"
    "http://127.0.0.1:5173,"
    "http://localhost:4173"
)
allowed_origins = [
    o.strip() for o in os.getenv("CORS_ORIGINS", default_origins).split(",") if o.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Auth router (login público, /me y /users protegidos internamente)
app.include_router(auth_router, prefix="/api")

# Módulos protegidos por autenticación JWT
auth_deps = [Depends(get_current_user)]
app.include_router(dashboard_router, prefix="/api", dependencies=auth_deps)
app.include_router(contacts_router, prefix="/api", dependencies=auth_deps)
app.include_router(inventory_router, prefix="/api", dependencies=auth_deps)
app.include_router(sales_router, prefix="/api", dependencies=auth_deps)
app.include_router(invoicing_router, prefix="/api", dependencies=auth_deps)


@app.get("/")
def root():
    return {
        "status": "online",
        "system": "Grupo Soluciones ERP API",
        "version": "2.5.0",
    }
