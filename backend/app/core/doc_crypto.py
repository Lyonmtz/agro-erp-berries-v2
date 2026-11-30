"""
Cifrado en reposo (AES-128-CBC + HMAC-SHA256 vía Fernet) para documentos reales de expedientes RH.
- Todo archivo nuevo se guarda con encabezado b'AGROENC1:' + ciphertext Fernet.
- Al descargar, si trae el encabezado se descifra al vuelo; si es un archivo legado sin cifrar, se devuelve tal cual.
- Usa DOC_ENCRYPTION_KEY (si está definida en entorno) o deriva una clave estable SHA-256 desde settings.secret_key.
"""

import base64
import hashlib
import os

from cryptography.fernet import Fernet

from app.core.config import settings

ENC_PREFIX = b"AGROENC1:"


def _get_fernet() -> Fernet:
    raw_key = os.environ.get("DOC_ENCRYPTION_KEY", "").strip()
    if raw_key:
        key_bytes = raw_key.encode("utf-8")
    else:
        digest = hashlib.sha256(f"agro-erp-docs::{settings.secret_key}".encode("utf-8")).digest()
        key_bytes = base64.urlsafe_b64encode(digest)
    return Fernet(key_bytes)


def encrypt_doc_bytes(plain: bytes) -> bytes:
    if plain.startswith(ENC_PREFIX):
        return plain
    token = _get_fernet().encrypt(plain)
    return ENC_PREFIX + token


def decrypt_doc_bytes(stored: bytes) -> bytes:
    if not stored.startswith(ENC_PREFIX):
        return stored
    token = stored[len(ENC_PREFIX) :]
    return _get_fernet().decrypt(token)
