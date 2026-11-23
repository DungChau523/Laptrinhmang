from django.urls import path, re_path
from .consumers import ChatConsumer, InvalidPathConsumer

websocket_urlpatterns = [
    path('ws/chat/<uuid:room>/', ChatConsumer.as_asgi()),
    re_path(r'^.*$', InvalidPathConsumer.as_asgi()),
]

