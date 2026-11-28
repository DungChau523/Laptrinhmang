from asgiref.sync import sync_to_async
from channels.testing import WebsocketCommunicator
from django.contrib.auth import get_user_model
from django.test import Client, TransactionTestCase, override_settings
from chat.models import Room
from chat.service import friends as friend_service
from chat.service import presence as presence_service
from config.asgi import application


@override_settings(PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher'])
class PresenceAndNotificationTests(TransactionTestCase):
    def setUp(self):
        presence_service.reset()
        User = get_user_model()
        self.owner = User.objects.create_user('owner', password='Owner-Secure-783!')
        self.member = User.objects.create_user('member', password='Member-Secure-783!')
        self.outsider = User.objects.create_user('outsider', password='Outside-Secure-783!')
        self.room = Room.objects.create(name='Nhóm Sprint 6', owner=self.owner)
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

    def tearDown(self):
        presence_service.reset()

    async def test_presence_auth_snapshot_refcount_and_offline_broadcast(self):
        # Anonymous blocked on both HTTP and WS
        self.assertEqual((await sync_to_async(Client().get)('/api/presence/')).status_code, 403)
        anon = WebsocketCommunicator(application, '/ws/presence/', headers=[(b'origin', b'http://localhost:5173')])
        self.assertFalse((await anon.connect())[0])
        await anon.disconnect()

        owner_ws = WebsocketCommunicator(application, '/ws/presence/', headers=self.headers['owner'])
        member_ws1 = WebsocketCommunicator(application, '/ws/presence/', headers=self.headers['member'])
        member_ws2 = WebsocketCommunicator(application, '/ws/presence/', headers=self.headers['member'])
        try:
            self.assertTrue((await owner_ws.connect())[0])
            snap1 = await owner_ws.receive_json_from()
            self.assertEqual(snap1, {'type': 'presence_snapshot', 'online': ['owner']})
            # Drain owner's own online broadcast
            self.assertEqual(
                await owner_ws.receive_json_from(),
                {'type': 'presence_update', 'username': 'owner', 'online': True},
            )

            # Member connects first tab -> owner receives online update
            self.assertTrue((await member_ws1.connect())[0])
            snap2 = await member_ws1.receive_json_from()
            self.assertEqual(snap2, {'type': 'presence_snapshot', 'online': ['member', 'owner']})
            await member_ws1.receive_json_from()  # member's own online broadcast
            self.assertEqual(
                await owner_ws.receive_json_from(),
                {'type': 'presence_update', 'username': 'member', 'online': True},
            )

            # HTTP presence endpoint matches
            resp = await sync_to_async(self.clients['owner'].get)('/api/presence/')
            self.assertEqual(resp.status_code, 200)
            self.assertEqual(resp.json(), {'online': ['member', 'owner']})

            # Member opens second tab then closes it -> still online (no offline broadcast)
            self.assertTrue((await member_ws2.connect())[0])
            await member_ws2.receive_json_from()  # snapshot
            self.assertTrue(await owner_ws.receive_nothing(timeout=0.1))
            await member_ws2.disconnect()
            self.assertTrue(await owner_ws.receive_nothing(timeout=0.1))
            self.assertTrue(presence_service.is_online('member'))

            # Member closes last tab -> owner receives offline update
            await member_ws1.disconnect()
            self.assertEqual(
                await owner_ws.receive_json_from(),
                {'type': 'presence_update', 'username': 'member', 'online': False},
            )
            self.assertFalse(presence_service.is_online('member'))
        finally:
            await owner_ws.disconnect()
            await member_ws1.disconnect()
            await member_ws2.disconnect()

    async def test_message_notify_reaches_room_member_only_and_logout_revokes_presence(self):
        member_presence = WebsocketCommunicator(application, '/ws/presence/', headers=self.headers['member'])
        outsider_presence = WebsocketCommunicator(application, '/ws/presence/', headers=self.headers['outsider'])
        owner_chat = WebsocketCommunicator(application, f'/ws/chat/{self.room.pk}/', headers=self.headers['owner'])
        try:
            self.assertTrue((await member_presence.connect())[0])
            await member_presence.receive_json_from()  # snapshot
            await member_presence.receive_json_from()  # self online

            self.assertTrue((await outsider_presence.connect())[0])
            await outsider_presence.receive_json_from()  # snapshot
            await outsider_presence.receive_json_from()  # self online
            await member_presence.receive_json_from()  # outsider online update

            self.assertTrue((await owner_chat.connect())[0])
            await owner_chat.send_json_to({'content': 'Thông báo tin mới!'})
            await owner_chat.receive_json_from()

            # Member receives realtime message_notify with decrypted plaintext
            notify = await member_presence.receive_json_from()
            self.assertEqual(notify['type'], 'message_notify')
            self.assertEqual(notify['message']['room'], str(self.room.pk))
            self.assertEqual(notify['message']['username'], 'owner')
            self.assertEqual(notify['message']['content'], 'Thông báo tin mới!')

            # Outsider does NOT receive notifications for a room they are not in
            self.assertTrue(await outsider_presence.receive_nothing(timeout=0.1))

            # Logout revokes presence WebSocket with 4401
            await sync_to_async(self.clients['member'].post)('/api/auth/logout/')
            self.assertEqual((await member_presence.receive_output())['code'], 4401)
        finally:
            await owner_chat.disconnect()
            await member_presence.disconnect()
            await outsider_presence.disconnect()

    async def test_friends_api_reports_live_online_status(self):
        req, _ = await sync_to_async(friend_service.send_request)(self.owner, username='member')
        await sync_to_async(friend_service.accept_request)(self.member, req.pk)

        offline_resp = await sync_to_async(self.clients['owner'].get)('/api/friends/')
        self.assertFalse(offline_resp.json()['friends'][0]['online'])

        member_ws = WebsocketCommunicator(application, '/ws/presence/', headers=self.headers['member'])
        try:
            self.assertTrue((await member_ws.connect())[0])
            await member_ws.receive_json_from()
            online_resp = await sync_to_async(self.clients['owner'].get)('/api/friends/')
            self.assertTrue(online_resp.json()['friends'][0]['online'])
        finally:
            await member_ws.disconnect()

        after_resp = await sync_to_async(self.clients['owner'].get)('/api/friends/')
        self.assertFalse(after_resp.json()['friends'][0]['online'])

    def test_admin_overview_requires_staff_and_returns_live_metrics(self):
        # Anonymous and non-staff rejected
        self.assertEqual(Client().get('/api/admin/overview/').status_code, 403)
        self.assertEqual(self.clients['owner'].get('/api/admin/overview/').status_code, 403)

        # Grant staff role and verify accurate metrics without leaking secrets
        self.owner.is_staff = True
        self.owner.save(update_fields=['is_staff'])
        resp = self.clients['owner'].get('/api/admin/overview/')
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data['totals']['users'], 3)
        self.assertEqual(data['totals']['rooms_group'], 1)
        self.assertIn('channel_layer', data['system'])
        self.assertNotIn('secret_key', str(data).lower())
