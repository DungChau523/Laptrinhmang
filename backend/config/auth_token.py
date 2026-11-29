"""HTTP, DRF, and ASGI WebSocket bearer-session authentication for browsers that block third-party cookies."""

from urllib.parse import parse_qs
from channels.db import database_sync_to_async
from django.conf import settings
from rest_framework.authentication import BaseAuthentication
from .tokens import (
    is_trusted_origin,
    load_session_store,
    load_user_from_session,
    verify_csrf_proof,
)


def _extract_bearer(request) -> str:
    header = request.headers.get('Authorization', '').strip()
    if header.lower().startswith('bearer '):
        return header[7:].strip()
    return ''


class TokenSessionMiddleware:
    """Restore Django session from signed Bearer token or verify signed CSRF proof when cookies are blocked."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        origin = request.headers.get('Origin', '').strip().rstrip('/')
        has_session_cookie = bool(request.COOKIES.get(settings.SESSION_COOKIE_NAME))

        bearer = _extract_bearer(request)
        if bearer and not has_session_cookie:
            if not origin or is_trusted_origin(origin, request=request):
                store = load_session_store(bearer)
                if store is not None:
                    request.session = store
                    request._auth_via_bearer = True
                    request._dont_enforce_csrf_checks = True

        if not getattr(request, '_dont_enforce_csrf_checks', False):
            proof = request.headers.get('X-CSRF-Proof', '').strip()
            if proof and verify_csrf_proof(proof, origin, request=request):
                request._dont_enforce_csrf_checks = True

        return self.get_response(request)


class BearerSessionAuthentication(BaseAuthentication):
    """DRF authentication matching TokenSessionMiddleware without requiring a CSRF cookie."""

    def authenticate(self, request):
        if not getattr(request._request, '_auth_via_bearer', False):
            return None
        user = getattr(request._request, 'user', None)
        if not user or not user.is_active:
            return None
        return (user, 'bearer_session')


def _load_ws_session_and_user(token: str):
    store = load_session_store(token)
    if store is None:
        return None, None
    user = load_user_from_session(store)
    if not user.is_authenticated:
        return None, None
    return store, user


class TokenAuthMiddleware:
    """Fallback Channels WebSocket auth using ?token=<signed_session_key> when cookies are blocked."""

    def __init__(self, inner):
        self.inner = inner

    async def __call__(self, scope, receive, send):
        user = scope.get('user')
        if not (user and getattr(user, 'is_authenticated', False)):
            query = parse_qs(scope.get('query_string', b'').decode('utf-8', errors='ignore'))
            token = (query.get('token') or [''])[0].strip()
            if token:
                store, resolved_user = await database_sync_to_async(_load_ws_session_and_user)(token)
                if store is not None and resolved_user is not None:
                    scope['session'] = store
                    scope['user'] = resolved_user
        return await self.inner(scope, receive, send)
