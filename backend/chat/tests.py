from django.test import TransactionTestCase
from channels.testing import WebsocketCommunicator
from channels.db import database_sync_to_async
from config.asgi import application
from .models import Message

class ChatTests(TransactionTestCase):
    def test_history_and_health(self):
        self.assertEqual(self.client.get('/api/health/').json(), {'status': 'ok'})
        for i in range(105):
            Message.objects.create(room='general', username='A', content=str(i))
        Message.objects.create(room='other', username='B', content='private')
        data = self.client.get('/api/rooms/general/messages/').json()
        self.assertEqual(len(data), 100)
        self.assertEqual(data[0]['content'], '5')
        self.assertEqual(data[-1]['content'], '104')

    async def test_broadcast_validation_and_room_isolation(self):
        headers = [(b'origin', b'http://localhost:5173')]
        first = WebsocketCommunicator(application, '/ws/chat/general/', headers=headers)
        second = WebsocketCommunicator(application, '/ws/chat/general/', headers=headers)
        other = WebsocketCommunicator(application, '/ws/chat/other/', headers=headers)
        clients = [first, second, other]
        try:
            for client in clients:
                self.assertTrue((await client.connect())[0])
            await first.send_json_to({'username': 'Minh', 'content': 'Xin chào'})
            message = await first.receive_json_from()
            self.assertEqual(message, await second.receive_json_from())
            self.assertEqual(message['content'], 'Xin chào')
            self.assertTrue(await other.receive_nothing(timeout=0.1))
            await first.send_json_to({'username': 'Minh', 'content': '   '})
            self.assertIn('error', await first.receive_json_from())
            await first.send_to(text_data='invalid json')
            self.assertIn('error', await first.receive_json_from())
            await first.send_json_to([])
            self.assertIn('error', await first.receive_json_from())
            self.assertEqual(await database_sync_to_async(Message.objects.count)(), 1)
        finally:
            for client in clients:
                await client.disconnect()

    async def test_external_origin_rejected(self):
        client = WebsocketCommunicator(application, '/ws/chat/general/',
                                      headers=[(b'origin', b'https://example.com')])
        self.assertFalse((await client.connect())[0])
        await client.disconnect()

