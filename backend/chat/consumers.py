import json
from channels.generic.websocket import JsonWebsocketConsumer
from asgiref.sync import async_to_sync
from .serializers import MessageSerializer

class ChatConsumer(JsonWebsocketConsumer):
    def connect(self):
        self.room = self.scope['url_route']['kwargs']['room']
        self.group = f'chat.{self.room}'
        async_to_sync(self.channel_layer.group_add)(self.group, self.channel_name)
        self.accept()

    def disconnect(self, close_code):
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
        serializer = MessageSerializer(data=content)
        if not serializer.is_valid():
            self.send_json({'error': serializer.errors})
            return
        serializer.save(room=self.room)
        async_to_sync(self.channel_layer.group_send)(
            self.group, {'type': 'chat.message', 'message': serializer.data}
        )

    def chat_message(self, event):
        self.send_json(event['message'])

