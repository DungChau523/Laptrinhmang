"""Cryptographically signed session and cross-origin CSRF tokens for cookie-blocked browsers (e.g. Safari ITP)."""

from importlib import import_module
from django.conf import settings
from django.contrib.auth import BACKEND_SESSION_KEY, HASH_SESSION_KEY, SESSION_KEY, load_backend
from django.contrib.auth.models import AnonymousUser
from django.core.signing import BadSignature, SignatureExpired, TimestampSigner
from django.utils.crypto import constant_time_compare

_SESSION_SIGNER = TimestampSigner(salt='pulsechat.session.v1')
_CSRF_PROOF_SIGNER = TimestampSigner(salt='pulsechat.csrf.v1')
_CSRF_PROOF_MAX_AGE = 60 * 60 * 24  # 24 hours


def _session_store_cls():
    return import_module(settings.SESSION_ENGINE).SessionStore


def make_session_token(session_key: str | None) -> str | None:
    if not session_key:
        return None
    return _SESSION_SIGNER.sign(session_key)


def read_session_token(token: str | None) -> str | None:
    if not token or not isinstance(token, str):
        return None
    try:
        return _SESSION_SIGNER.unsign(token, max_age=settings.SESSION_COOKIE_AGE)
    except (BadSignature, SignatureExpired):
        return None


def load_session_store(token: str | None):
    session_key = read_session_token(token)
    if not session_key:
        return None
    store = _session_store_cls()(session_key=session_key)
    if not store.exists(session_key):
        return None
    return store


def load_user_from_session(store):
    """Mirror django.contrib.auth.get_user() for a standalone SessionStore."""
    if store is None:
        return AnonymousUser()
    user_id = store.get(SESSION_KEY)
    backend_path = store.get(BACKEND_SESSION_KEY)
    if not user_id or not backend_path or backend_path not in settings.AUTHENTICATION_BACKENDS:
        return AnonymousUser()
    try:
        backend = load_backend(backend_path)
        user = backend.get_user(user_id)
    except Exception:
        return AnonymousUser()
    if user is None or not user.is_active:
        return AnonymousUser()
    session_hash = store.get(HASH_SESSION_KEY)
    if session_hash and hasattr(user, 'get_session_auth_hash'):
        expected = user.get_session_auth_hash()
        if not constant_time_compare(session_hash, expected):
            return AnonymousUser()
    return user


def is_trusted_origin(origin: str | None, request=None) -> bool:
    clean = (origin or '').strip().rstrip('/')
    if not clean:
        return False
    if clean in settings.CSRF_TRUSTED_ORIGINS:
        return True
    if request is not None:
        try:
            same_origin = f'{request.scheme}://{request.get_host()}'
            if constant_time_compare(clean, same_origin):
                return True
        except Exception:
            pass
    return False


def make_csrf_proof(origin: str | None, request=None) -> str | None:
    clean = (origin or '').strip().rstrip('/')
    if not is_trusted_origin(clean, request=request):
        return None
    return _CSRF_PROOF_SIGNER.sign(clean)


def verify_csrf_proof(proof: str | None, origin: str | None, request=None) -> bool:
    clean = (origin or '').strip().rstrip('/')
    if not proof or not is_trusted_origin(clean, request=request):
        return False
    try:
        signed_origin = _CSRF_PROOF_SIGNER.unsign(proof, max_age=_CSRF_PROOF_MAX_AGE)
    except (BadSignature, SignatureExpired):
        return False
    return constant_time_compare(signed_origin, clean)
