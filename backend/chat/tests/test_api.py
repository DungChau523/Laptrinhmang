import uuid
import json
from unittest.mock import patch
from channels.layers import get_channel_layer
from asgiref.sync import sync_to_async
from django.contrib.auth import get_user_model
from django.test import Client, TransactionTestCase, override_settings
from channels.testing import WebsocketCommunicator
from config.asgi import application
from chat.models import Message, Room


@override_settings(PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher'])
class ChatTests(TransactionTestCase):
    def setUp(self):
        User = get_user_model()
        self.owner = User.objects.create_user('owner', password='Owner-Secure-783!')
        self.member = User.objects.create_user('member', password='Member-Secure-783!')
        self.outsider = User.objects.create_user('outsider', password='Outside-Secure-783!')
        self.room = Room.objects.create(name='Nhóm học', owner=self.owner)
        self.room.members.add(self.owner, self.member)
        self.clients = {}
        self.headers = {}
        for user in [self.owner, self.member, self.outsider]:
            client = Client()
            client.force_login(user)
            self.clients[user.username] = client
            self.headers[user.username] = [
                (b'origin', b'http://localhost:5173'),
                (b'cookie', f'sessionid={client.cookies["sessionid"].value}'.encode()),
            ]

    def test_create_list_and_members(self):
        client = self.clients['owner']
        response = client.post('/api/rooms/', {'name': '  Phòng mới  '}, content_type='application/json')
        self.assertEqual(response.status_code, 201)
        room = response.json()
        self.assertEqual(room['name'], 'Phòng mới')
        self.assertEqual(room['members'], ['owner'])
        url = f'/api/rooms/{room["id"]}/members/'
        self.assertEqual(client.post(url, {'username': 'missing'}, content_type='application/json').status_code, 404)
        self.assertEqual(client.post(url, {'username': 'member'}, content_type='application/json').status_code, 201)
        self.assertEqual(client.post(url, {'username': 'member'}, content_type='application/json').status_code, 400)
        self.assertEqual(self.clients['member'].post(url, {'username': 'outsider'}, content_type='application/json').status_code, 403)
        self.assertEqual(self.clients['outsider'].get(url).status_code, 404)
        self.assertEqual(self.clients['outsider'].get('/api/rooms/').json(), [])
        ids = [item['id'] for item in self.clients['member'].get('/api/rooms/').json()]
        self.assertIn(room['id'], ids)
        self.assertEqual(client.post('/api/rooms/', {'name': '  '}, content_type='application/json').status_code, 400)
        self.assertEqual(client.post('/api/rooms/', {'name': 'x' * 81}, content_type='application/json').status_code, 400)

    def test_history_permissions_and_legacy_preservation(self):
        for i in range(105):
            Message.objects.create(room=str(self.room.pk), conversation=self.room, sender=self.owner, username='owner', content=str(i))
        legacy = Message.objects.create(room='general', username='Anonymous', content='Legacy message')
        url = f'/api/rooms/{self.room.pk}/messages/'
        self.assertEqual(Client().get(url).status_code, 403)
        self.assertEqual(Client().post('/api/rooms/', {'name': 'No auth'}).status_code, 403)
        self.assertEqual(self.clients['outsider'].get(url).status_code, 404)
        data = self.clients['member'].get(url).json()
        self.assertEqual(len(data), 100)
        self.assertEqual(data[0]['content'], '5')
        self.assertEqual(data[-1]['content'], '104')
        self.assertTrue(Message.objects.filter(pk=legacy.pk, conversation=None).exists())
        self.assertEqual(self.clients['owner'].get('/api/rooms/general/messages/').status_code, 404)
        self.assertEqual(self.client.get('/api/health/').json(), {'status': 'ok'})

    def test_registration_login_logout_and_csrf(self):
        client = Client(enforce_csrf_checks=True)
        data = {'username': 'newuser', 'email': 'newuser@example.com', 'password1': 'Learning-Chat-793!', 'password2': 'Learning-Chat-793!'}
        self.assertEqual(client.post('/api/auth/register/', data, content_type='application/json').status_code, 403)
        client.get('/api/auth/session/')
        def post(path, payload):
            return client.post(path, payload, content_type='application/json', HTTP_X_CSRFTOKEN=client.cookies['csrftoken'].value,
                               HTTP_ORIGIN='http://localhost:5173')
        result = post('/api/auth/register/', data)
        self.assertEqual(result.status_code, 201)
        self.assertEqual(result.json()['user']['username'], 'newuser')
        self.assertTrue(get_user_model().objects.get(username='newuser').check_password(data['password1']))
        self.assertEqual(client.post('/api/rooms/', {'name': 'No CSRF'}, content_type='application/json').status_code, 403)
        self.assertEqual(post('/api/rooms/', {'name': 'With CSRF'}).status_code, 201)
        self.assertEqual(post('/api/auth/register/', data).status_code, 409)
        self.assertEqual(post('/api/auth/logout/', {}).status_code, 200)
        self.assertIsNone(client.get('/api/auth/session/').json()['user'])
        self.assertEqual(post('/api/auth/login/', {'username': 'newuser', 'password': 'wrong'}).status_code, 401)
        self.assertEqual(post('/api/auth/login/', {'username': 'newuser', 'password': data['password1']}).status_code, 200)
        self.assertEqual(post('/api/auth/register/', []).status_code, 400)

    async def test_websocket_denies_anonymous_outsider_and_bad_origin(self):
        for headers in [
            [(b'origin', b'http://localhost:5173')],
            self.headers['outsider'],
            [(b'origin', b'https://example.com'), self.headers['owner'][1]],
        ]:
            client = WebsocketCommunicator(application, f'/ws/chat/{self.room.pk}/', headers=headers)
            self.assertFalse((await client.connect())[0])
            await client.disconnect()
        missing = WebsocketCommunicator(application, f'/ws/chat/{uuid.uuid4()}/', headers=self.headers['owner'])
        self.assertFalse((await missing.connect())[0])
        await missing.disconnect()

    async def test_broadcast_identity_and_validation(self):
        clients = [WebsocketCommunicator(application, f'/ws/chat/{self.room.pk}/', headers=self.headers[name])
                   for name in ['owner', 'member']]
        try:
            for client in clients:
                self.assertTrue((await client.connect())[0])
            await clients[0].send_json_to({'username': 'outsider', 'content': 'Xin chào'})
            message = await clients[0].receive_json_from()
            other_message = await clients[1].receive_json_from()
            self.assertTrue(message.pop('is_own'))
            self.assertFalse(other_message.pop('is_own'))
            self.assertEqual(message, other_message)
            self.assertEqual(message['username'], 'owner')
            for bad in [{'content': '  '}, {'content': 'x' * 2001}, [], {}]:
                await clients[0].send_json_to(bad)
                self.assertIn('error', await clients[0].receive_json_from())
            await clients[0].send_to(text_data='invalid json')
            self.assertIn('error', await clients[0].receive_json_from())
            await clients[0].send_to(text_data='x' * 16001)
            self.assertIn('error', await clients[0].receive_json_from())
            self.assertEqual(await sync_to_async(Message.objects.count)(), 1)
            saved = await sync_to_async(Message.objects.get)()
            self.assertEqual(saved.sender_id, self.owner.pk)
            self.assertEqual(saved.conversation_id, self.room.pk)
        finally:
            for client in clients:
                await client.disconnect()

    async def test_room_isolation_and_logout_closes_socket(self):
        other = await sync_to_async(Room.objects.create)(name='Other', owner=self.owner)
        await sync_to_async(other.members.add)(self.owner)
        first = WebsocketCommunicator(application, f'/ws/chat/{self.room.pk}/', headers=self.headers['owner'])
        second = WebsocketCommunicator(application, f'/ws/chat/{other.pk}/', headers=self.headers['owner'])
        try:
            self.assertTrue((await first.connect())[0])
            self.assertTrue((await second.connect())[0])
            await first.send_json_to({'content': 'Only this room'})
            await first.receive_json_from()
            self.assertTrue(await second.receive_nothing(timeout=0.1))
            await sync_to_async(self.clients['owner'].post)('/api/auth/logout/')
            self.assertEqual((await first.receive_output())['code'], 4401)
            self.assertEqual((await second.receive_output())['code'], 4401)
        finally:
            await first.disconnect()
            await second.disconnect()

    async def test_binary_utf8_packet_limit_and_invalid_path(self):
        client = WebsocketCommunicator(application, f'/ws/chat/{self.room.pk}/', headers=self.headers['owner'])
        try:
            self.assertTrue((await client.connect())[0])
            await client.send_to(bytes_data=b'binary')
            self.assertIn('error', await client.receive_json_from())
            raw = json.dumps({'content': '😀' * 4000}, ensure_ascii=False)
            self.assertLess(len(raw), 16000)
            self.assertGreater(len(raw.encode('utf-8')), 16000)
            await client.send_to(text_data=raw)
            self.assertEqual((await client.receive_json_from())['error'], 'Dữ liệu không hợp lệ hoặc quá dài.')
            for value in [None, 'text', 10, {'content': ' '}]:
                await client.send_json_to(value)
                self.assertIn('error', await client.receive_json_from())
            self.assertEqual(await sync_to_async(Message.objects.count)(), 0)
            await client.send_json_to({'content': 'x' * 2000})
            self.assertEqual(len((await client.receive_json_from())['content']), 2000)
        finally:
            await client.disconnect()
        invalid = WebsocketCommunicator(application, '/ws/chat/not-a-uuid/', headers=self.headers['owner'])
        self.assertFalse((await invalid.connect())[0])
        await invalid.disconnect()

    async def test_disconnect_discards_room_and_session_groups(self):
        layer = get_channel_layer()
        with patch.object(layer, 'group_discard', wraps=layer.group_discard) as discard:
            client = WebsocketCommunicator(application, f'/ws/chat/{self.room.pk}/', headers=self.headers['owner'])
            self.assertTrue((await client.connect())[0])
            await client.disconnect(code=1001)
            groups = [call.args[0] for call in discard.call_args_list]
            self.assertIn(f'chat.{self.room.pk}', groups)
            self.assertTrue(any(group.startswith('session.') for group in groups))

    @override_settings(
        CORS_ALLOWED_ORIGINS=['https://pulsechat.vercel.app'],
        CSRF_TRUSTED_ORIGINS=['https://pulsechat.vercel.app'],
    )
    async def test_safari_cookie_blocked_end_to_end_http_and_websocket(self):
        origin = 'https://pulsechat.vercel.app'
        safari = Client(enforce_csrf_checks=True)

        # 1. GET /api/auth/session/ returns signed csrfProof for trusted Origin.
        session_resp = await sync_to_async(safari.get)('/api/auth/session/', HTTP_ORIGIN=origin)
        self.assertEqual(session_resp.status_code, 200)
        csrf_proof = session_resp.json().get('csrfProof')
        self.assertTrue(csrf_proof)
        safari.cookies.clear()

        # Untrusted origin or forged proof must still fail CSRF with 403.
        owner_password = 'Owner-Secure-783!'
        forged = await sync_to_async(safari.post)(
            '/api/auth/login/',
            {'username': 'owner', 'password': owner_password},
            content_type='application/json',
            HTTP_ORIGIN=origin,
            HTTP_X_CSRF_PROOF='forged-proof',
        )
        self.assertEqual(forged.status_code, 403)
        self.assertEqual(forged.json()['code'], 'csrf_failed')

        evil = await sync_to_async(safari.post)(
            '/api/auth/login/',
            {'username': 'owner', 'password': owner_password},
            content_type='application/json',
            HTTP_ORIGIN='https://evil.example',
            HTTP_X_CSRF_PROOF=csrf_proof,
        )
        self.assertEqual(evil.status_code, 403)

        # 2. Login with ZERO cookies using X-CSRF-Proof returns signed authToken.
        safari.cookies.clear()
        login_resp = await sync_to_async(safari.post)(
            '/api/auth/login/',
            {'username': 'owner', 'password': owner_password},
            content_type='application/json',
            HTTP_ORIGIN=origin,
            HTTP_X_CSRF_PROOF=csrf_proof,
        )
        self.assertEqual(login_resp.status_code, 200)
        auth_token = login_resp.json().get('authToken')
        self.assertTrue(auth_token)

        # 3. Subsequent GET & POST (DRF views) work with ZERO cookies via Bearer token.
        safari.cookies.clear()
        bearer = f'Bearer {auth_token}'
        rooms_get = await sync_to_async(safari.get)(
            '/api/rooms/', HTTP_ORIGIN=origin, HTTP_AUTHORIZATION=bearer,
        )
        self.assertEqual(rooms_get.status_code, 200)
        self.assertGreaterEqual(len(rooms_get.json()), 1)

        safari.cookies.clear()
        room_create = await sync_to_async(safari.post)(
            '/api/rooms/',
            {'name': 'Safari Room'},
            content_type='application/json',
            HTTP_ORIGIN=origin,
            HTTP_AUTHORIZATION=bearer,
        )
        self.assertEqual(room_create.status_code, 201)
        new_room_id = room_create.json()['id']

        # 4. WebSocket authenticates with ZERO cookies via ?token= and receives messages.
        ws_headers = [(b'origin', origin.encode())]
        ws = WebsocketCommunicator(
            application,
            f'/ws/chat/{new_room_id}/?token={auth_token}',
            headers=ws_headers,
        )
        try:
            connected, _ = await ws.connect()
            self.assertTrue(connected)
            await ws.send_json_to({'content': 'Hello from Safari'})
            received = await ws.receive_json_from()
            self.assertEqual(received['content'], 'Hello from Safari')
            self.assertEqual(received['username'], 'owner')

            # 5. Logout with ZERO cookies revokes DB session AND closes WebSocket with 4401.
            safari.cookies.clear()
            logout_resp = await sync_to_async(safari.post)(
                '/api/auth/logout/',
                {},
                content_type='application/json',
                HTTP_ORIGIN=origin,
                HTTP_AUTHORIZATION=bearer,
            )
            self.assertEqual(logout_resp.status_code, 200)
            self.assertIsNone(logout_resp.json()['authToken'])
            self.assertEqual((await ws.receive_output())['code'], 4401)
        finally:
            await ws.disconnect()

        # 6. Replaying revoked authToken fails on both HTTP and WebSocket.
        safari.cookies.clear()
        after_logout = await sync_to_async(safari.get)(
            '/api/rooms/', HTTP_ORIGIN=origin, HTTP_AUTHORIZATION=bearer,
        )
        self.assertEqual(after_logout.status_code, 403)
        revoked_ws = WebsocketCommunicator(
            application,
            f'/ws/chat/{new_room_id}/?token={auth_token}',
            headers=ws_headers,
        )
        self.assertFalse((await revoked_ws.connect())[0])
        await revoked_ws.disconnect()

