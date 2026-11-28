from django.urls import path, re_path
from .consumers import ChatConsumer, InvalidPathConsumer, PresenceConsumer

websocket_urlpatterns = [
    path('ws/presence/', PresenceConsumer.as_asgi()),
    path('ws/chat/<uuid:room>/', ChatConsumer.as_asgi()),
    re_path(r'^.*$', InvalidPathConsumer.as_asgi()),
]

