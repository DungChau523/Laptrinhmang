import base64
from functools import lru_cache
import os

from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from django.conf import settings

PREFIX = 'enc:v1:'


@lru_cache(maxsize=4)
def _cipher(key: bytes) -> AESGCM:
    return AESGCM(key)


def encrypt_content(plaintext: str, room: str) -> str:
    nonce = os.urandom(12)
    ct = _cipher(settings.CHAT_ENCRYPTION_KEY).encrypt(
        nonce, plaintext.encode('utf-8'), room.encode('utf-8')
    )
    return PREFIX + base64.urlsafe_b64encode(nonce + ct).decode('ascii')


def decrypt_content(stored: str, room: str) -> str:
    if not stored or not stored.startswith(PREFIX):
        return stored
    raw = base64.b64decode(stored[len(PREFIX):], altchars=b'-_', validate=True)
    if len(raw) < 28:
        raise ValueError('Invalid ciphertext payload.')
    plaintext = _cipher(settings.CHAT_ENCRYPTION_KEY).decrypt(
        raw[:12], raw[12:], room.encode('utf-8')
    )
    return plaintext.decode('utf-8')
