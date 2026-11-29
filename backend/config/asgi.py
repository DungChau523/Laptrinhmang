import os
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')
from django.core.asgi import get_asgi_application
django_asgi_app = get_asgi_application()
from channels.routing import ProtocolTypeRouter, URLRouter
from channels.auth import AuthMiddlewareStack
from channels.security.websocket import OriginValidator
from django.conf import settings
from chat.api.routing import websocket_urlpatterns
from config.auth_token import TokenAuthMiddleware


class DynamicOriginValidator:
    def __init__(self, inner):
        self.inner = inner

    async def __call__(self, scope, receive, send):
        validator = OriginValidator(
            self.inner,
            [*settings.ALLOWED_HOSTS, *settings.CORS_ALLOWED_ORIGINS],
        )
        return await validator(scope, receive, send)


application = ProtocolTypeRouter({
    'http': django_asgi_app,
    'websocket': DynamicOriginValidator(
        AuthMiddlewareStack(TokenAuthMiddleware(URLRouter(websocket_urlpatterns))),
    ),
})

