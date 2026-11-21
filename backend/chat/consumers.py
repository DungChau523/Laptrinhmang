import json
from urllib.parse import parse_qs
from channels.generic.websocket import JsonWebsocketConsumer
from asgiref.sync import async_to_sync
from .serializers import MessageSerializer

class ChatConsumer(JsonWebsocketConsumer):
    def connect(self):
        params = parse_qs(self.scope.get('query_string', b'').decode('utf-8', errors='ignore'))
        username = params.get('username', [''])[0].strip()
        if not username or len(username) > 40:
            self.close(code=4001)
            return
        self.username = username
        self.room = self.scope['url_route']['kwargs']['room']
        self.group = f'chat.{self.room}'
        async_to_sync(self.channel_layer.group_add)(self.group, self.channel_name)
        self.accept()

    def disconnect(self, close_code):
        if hasattr(self, 'group') and self.channel_layer:
            async_to_sync(self.channel_layer.group_discard)(self.group, self.channel_name)

    def receive(self, text_data=None, bytes_data=None, **kwargs):
        if text_data is None or len(text_data) > 16000:
            self.send_json({'error': 'Dữ liệu không hợp lệ hoặc quá dài.'})
            return
        try:
            super().receive(text_data=text_data, **kwargs)
        except json.JSONDecodeError:
            self.send_json({'error': 'JSON không hợp lệ.'})

    def receive_json(self, content, **kwargs):
        if not isinstance(content, dict):
            self.send_json({'error': 'Dữ liệu không hợp lệ.'})
            return
        serializer = MessageSerializer(data={**content, 'username': self.username})
        if not serializer.is_valid():
            self.send_json({'error': serializer.errors})
            return
        serializer.save(room=self.room)
        async_to_sync(self.channel_layer.group_send)(
            self.group,
            {'type': 'chat.message', 'message': serializer.data, 'sender': self.channel_name},
        )

    def chat_message(self, event):
        self.send_json({**event['message'], 'is_own': event.get('sender') == self.channel_name})

