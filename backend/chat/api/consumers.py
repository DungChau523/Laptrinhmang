import json
from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncJsonWebsocketConsumer
from chat.service import messages as message_service
from chat.service import rooms as room_service
from chat.service.errors import RoomNotFound
from .serializers import MessageSerializer


def _format_ws_validation_error(errors):
    content_errors = errors.get('content') if isinstance(errors, dict) else None
    if content_errors:
        code = getattr(content_errors[0], 'code', None)
        if code in ('required', 'blank', 'null'):
            return 'Nội dung tin nhắn không được để trống.'
        if code == 'max_length':
            return 'Nội dung tin nhắn tối đa 2000 ký tự.'
    return 'Dữ liệu không hợp lệ.'


class InvalidPathConsumer(AsyncJsonWebsocketConsumer):
    async def connect(self):
        await self.close(code=4400)


class ChatConsumer(AsyncJsonWebsocketConsumer):
    async def connect(self):
        self.groups_joined = []
        self.user = self.scope['user']
        self.room = self.scope['url_route']['kwargs']['room']
        if not self.user.is_authenticated:
            await self.close(code=4401)
            return
        try:
            await database_sync_to_async(room_service.get_member_room)(self.user, self.room)
        except RoomNotFound:
            await self.close(code=4403)
            return
        self.group = f'chat.{self.room}'
        self.groups_joined = [self.group, f'session.{self.scope["session"].session_key}']
        for group in self.groups_joined:
            await self.channel_layer.group_add(group, self.channel_name)
        await self.accept()

    async def disconnect(self, close_code):
        if not self.channel_layer:
            return
        for group in getattr(self, 'groups_joined', []):
            await self.channel_layer.group_discard(group, self.channel_name)

    async def session_revoked(self, event):
        await self.close(code=4401)

    async def receive(self, text_data=None, bytes_data=None, **kwargs):
        if text_data is None or len(text_data.encode('utf-8')) > 16000:
            await self.send_json({'error': 'Dữ liệu không hợp lệ hoặc quá dài.'})
            return
        try:
            await super().receive(text_data=text_data, **kwargs)
        except json.JSONDecodeError:
            await self.send_json({'error': 'JSON không hợp lệ.'})

    async def receive_json(self, content, **kwargs):
        if not isinstance(content, dict):
            await self.send_json({'error': 'Dữ liệu không hợp lệ.'})
            return
        serializer = MessageSerializer(data=content)
        if not serializer.is_valid():
            await self.send_json({'error': _format_ws_validation_error(serializer.errors)})
            return
        try:
            message = await database_sync_to_async(message_service.send_message)(
                self.user, self.room, content=serializer.validated_data['content'])
        except RoomNotFound:
            await self.close(code=4403)
            return
        await self.channel_layer.group_send(
            self.group, {'type': 'chat.message', 'message': MessageSerializer(message).data,
                         'sender': self.channel_name})

    async def chat_message(self, event):
        await self.send_json({**event['message'], 'is_own': event.get('sender') == self.channel_name})

