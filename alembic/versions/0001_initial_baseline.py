"""Baseline inicial del esquema ERP Grupo Soluciones (PostgreSQL / SQLite).

Revision ID: 0001_initial_baseline
Revises: None
Create Date: 2026-12-19

Nota de adopción en bases ya existentes (Render PostgreSQL):
    alembic stamp head
"""
from typing import Sequence, Union

from alembic import op
from backend.app.core.database import Base
from backend.app.models import models as _models  # noqa: F401

revision: str = "0001_initial_baseline"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    Base.metadata.create_all(bind=bind, checkfirst=True)


def downgrade() -> None:
    # Intencionalmente no destructivo para proteger datos históricos de facturación DIAN.
    pass
