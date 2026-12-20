"""
Utilidad de cifrado en reposo (Fernet / AES-128-CBC + HMAC-SHA256) para secretos
sensibles de DianConfig (contraseña SMTP, contraseña certificado .p12, PIN de software
y certificado .p12 en base64).

Los valores cifrados llevan el prefijo 'enc::' para mantener compatibilidad total
con registros existentes en texto plano dentro de PostgreSQL/SQLite.
"""
import base64
import hashlib
import os
from typing import Optional

from cryptography.fernet import Fernet, InvalidToken

ENC_PREFIX = "enc::"


def _get_fernet() -> Fernet:
    raw_key = os.getenv("ENCRYPTION_KEY") or os.getenv("JWT_SECRET") or "super-secret-erp-odoo-jwt-key-2026-cloud"
    digest = hashlib.sha256(raw_key.encode("utf-8")).digest()
    fernet_key = base64.urlsafe_b64encode(digest)
    return Fernet(fernet_key)


def encrypt_secret(value: Optional[str]) -> Optional[str]:
    """Cifra un texto plano si aún no está cifrado."""
    if value is None or value == "":
        return value
    if value.startswith(ENC_PREFIX):
        return value
    token = _get_fernet().encrypt(value.encode("utf-8")).decode("ascii")
    return f"{ENC_PREFIX}{token}"


def decrypt_secret(value: Optional[str]) -> Optional[str]:
    """Descifra un valor con prefijo 'enc::'. Si es texto plano heredado, lo devuelve tal cual."""
    if value is None or value == "":
        return value
    if not value.startswith(ENC_PREFIX):
        return value
    token = value[len(ENC_PREFIX):]
    try:
        return _get_fernet().decrypt(token.encode("ascii")).decode("utf-8")
    except (InvalidToken, Exception):
        # Si cambió la clave de entorno, no romper la app silenciosamente con datos corruptos
        return ""
