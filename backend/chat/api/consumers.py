import json
from asgiref.sync import async_to_sync
from channels.generic.websocket import JsonWebsocketConsumer
from chat.service import messages as message_service
from chat.service import rooms as room_service
from chat.service.errors import RoomNotFound
from .serializers import MessageSerializer


class InvalidPathConsumer(JsonWebsocketConsumer):
    def connect(self):
        self.close(code=4400)


class ChatConsumer(JsonWebsocketConsumer):
    def connect(self):
        self.groups_joined = []
        self.user = self.scope['user']
        self.room = self.scope['url_route']['kwargs']['room']
        if not self.user.is_authenticated:
            self.close(code=4401)
            return
        try:
            room_service.get_member_room(self.user, self.room)
        except RoomNotFound:
            self.close(code=4403)
            return
        self.group = f'chat.{self.room}'
        self.groups_joined = [self.group, f'session.{self.scope["session"].session_key}']
        for group in self.groups_joined:
            async_to_sync(self.channel_layer.group_add)(group, self.channel_name)
        self.accept()

    def disconnect(self, close_code):
        for group in getattr(self, 'groups_joined', []):
            async_to_sync(self.channel_layer.group_discard)(group, self.channel_name)

    def session_revoked(self, event):
        self.close(code=4401)

    def receive(self, text_data=None, bytes_data=None, **kwargs):
        if text_data is None or len(text_data.encode('utf-8')) > 16000:
            self.send_json({'error': 'Dữ liệu không hợp lệ hoặc quá dài.'})
            return
        try:
            super().receive(text_data=text_data, **kwargs)
        except json.JSONDecodeError:
            self.send_json({'error': 'JSON không hợp lệ.'})

    def receive_json(self, content, **kwargs):
        serializer = MessageSerializer(data=content)
        if not serializer.is_valid():
            self.send_json({'error': serializer.errors})
            return
        try:
            message = message_service.send_message(
                self.user, self.room, content=serializer.validated_data['content'])
        except RoomNotFound:
            self.close(code=4403)
            return
        async_to_sync(self.channel_layer.group_send)(
            self.group, {'type': 'chat.message', 'message': MessageSerializer(message).data,
                         'sender': self.channel_name})

    def chat_message(self, event):
        self.send_json({**event['message'], 'is_own': event.get('sender') == self.channel_name})

