import base64
from datetime import timedelta
import hashlib
import os
import runpy
from pathlib import Path
from unittest.mock import patch

from asgiref.sync import sync_to_async
from channels.testing import WebsocketCommunicator
from cryptography.exceptions import InvalidTag
from django.conf import settings
from django.contrib.auth import get_user_model
from django.test import Client, TransactionTestCase, override_settings
from django.utils import timezone

from config.asgi import application
from chat.database import rooms as room_db
from chat.database import throttle as throttle_db
from chat.models import LoginThrottle, Message, Room
from chat.service import messages as message_service
from chat.service.crypto import PREFIX, decrypt_content, encrypt_content


@override_settings(PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher'])
class CryptoAndOptimizationTests(TransactionTestCase):
    def setUp(self):
        User = get_user_model()
        self.owner = User.objects.create_user('owner', password='Owner-Secure-783!')
        self.member = User.objects.create_user('member', password='Member-Secure-783!')
        self.room = Room.objects.create(name='Encrypted Room', owner=self.owner)
        self.room.members.add(self.owner, self.member)
        self.other_room = Room.objects.create(name='Other Room', owner=self.owner)
        self.other_room.members.add(self.owner)
        self.client_owner = Client()
        self.client_owner.force_login(self.owner)
        self.owner_headers = [
            (b'origin', b'http://localhost:5173'),
            (b'cookie', f'sessionid={self.client_owner.cookies["sessionid"].value}'.encode()),
        ]

    def test_db_stores_ciphertext_without_plaintext(self):
        plaintext = 'Mật khẩu bí mật 12345'
        saved = message_service.send_message(self.owner, self.room.pk, content=plaintext)
        self.assertEqual(saved.content, plaintext)
        stored = Message.objects.get(pk=saved.pk).content
        self.assertTrue(stored.startswith(PREFIX))
        self.assertNotIn(plaintext, stored)

    def test_identical_messages_produce_different_ciphertexts(self):
        plaintext = 'Cùng một nội dung'
        m1 = message_service.send_message(self.owner, self.room.pk, content=plaintext)
        m2 = message_service.send_message(self.member, self.room.pk, content=plaintext)
        raw1 = Message.objects.get(pk=m1.pk).content
        raw2 = Message.objects.get(pk=m2.pk).content
        self.assertTrue(raw1.startswith(PREFIX))
        self.assertTrue(raw2.startswith(PREFIX))
        self.assertNotEqual(raw1, raw2)
        self.assertEqual(decrypt_content(raw1, str(self.room.pk)), plaintext)
        self.assertEqual(decrypt_content(raw2, str(self.room.pk)), plaintext)

    async def test_websocket_and_rest_history_round_trip_plaintext(self):
        client = WebsocketCommunicator(
            application, f'/ws/chat/{self.room.pk}/', headers=self.owner_headers
        )
        try:
            self.assertTrue((await client.connect())[0])
            plaintext = 'Tin nhắn đầu cuối ở backend'
            await client.send_json_to({'content': plaintext})
            ws_msg = await client.receive_json_from()
            self.assertEqual(ws_msg['content'], plaintext)
            self.assertTrue(ws_msg['is_own'])

            stored = await sync_to_async(lambda: Message.objects.get(pk=ws_msg['id']).content)()
            self.assertTrue(stored.startswith(PREFIX))
            self.assertNotIn(plaintext, stored)

            history = await sync_to_async(
                lambda: self.client_owner.get(f'/api/rooms/{self.room.pk}/messages/').json()
            )()
            self.assertEqual(len(history), 1)
            self.assertEqual(history[0]['content'], plaintext)
        finally:
            await client.disconnect()

    def test_tampered_ciphertext_and_room_mismatch(self):
        room_id = str(self.room.pk)
        other_id = str(self.other_room.pk)
        encrypted = encrypt_content('Nội dung gốc', room_id)
        raw = bytearray(base64.urlsafe_b64decode(encrypted[len(PREFIX):]))
        raw[-1] ^= 0xFF
        tampered = PREFIX + base64.urlsafe_b64encode(bytes(raw)).decode('ascii')

        with self.assertRaises(InvalidTag):
            decrypt_content(tampered, room_id)
        with self.assertRaises(InvalidTag):
            decrypt_content(encrypted, other_id)

        tampered_msg = Message.objects.create(
            room=room_id, conversation=self.room, sender=self.owner, username='owner', content=tampered
        )
        moved_msg = Message.objects.create(
            room=other_id, conversation=self.other_room, sender=self.owner, username='owner', content=encrypted
        )

        with self.assertLogs('chat.service.messages', level='ERROR'):
            room_data = self.client_owner.get(f'/api/rooms/{self.room.pk}/messages/').json()
            other_data = self.client_owner.get(f'/api/rooms/{self.other_room.pk}/messages/').json()

        self.assertEqual(room_data[0]['id'], tampered_msg.id)
        self.assertEqual(room_data[0]['content'], '[Không thể giải mã tin nhắn]')
        self.assertEqual(other_data[0]['id'], moved_msg.id)
        self.assertEqual(other_data[0]['content'], '[Không thể giải mã tin nhắn]')

        injected = encrypted[:12] + '!' + encrypted[12:]
        short_payload = PREFIX + base64.urlsafe_b64encode(b'x' * 27).decode('ascii')
        with self.assertRaises(ValueError):
            decrypt_content(injected, room_id)
        with self.assertRaises(ValueError):
            decrypt_content(short_payload, room_id)

    def test_mixed_batch_history_serialization(self):
        room_id = str(self.room.pk)
        other_id = str(self.other_room.pk)
        valid_enc = encrypt_content('Hợp lệ', room_id)
        wrong_room_enc = encrypt_content('Sai phòng', other_id)
        tampered_raw = bytearray(base64.urlsafe_b64decode(valid_enc[len(PREFIX):]))
        tampered_raw[-1] ^= 0xFF
        tampered_enc = PREFIX + base64.urlsafe_b64encode(bytes(tampered_raw)).decode('ascii')

        for idx, content in enumerate([
            'Tin nhắn cũ',
            valid_enc,
            tampered_enc,
            wrong_room_enc,
            valid_enc[:12] + ' ' + valid_enc[12:],
            PREFIX,
        ], start=1):
            Message.objects.create(
                room=room_id, conversation=self.room, sender=self.owner, username=f'U{idx}', content=content
            )

        with self.assertLogs('chat.service.messages', level='ERROR') as logs:
            data = self.client_owner.get(f'/api/rooms/{self.room.pk}/messages/').json()

        self.assertEqual(
            [m['content'] for m in data],
            [
                'Tin nhắn cũ',
                'Hợp lệ',
                '[Không thể giải mã tin nhắn]',
                '[Không thể giải mã tin nhắn]',
                '[Không thể giải mã tin nhắn]',
                '[Không thể giải mã tin nhắn]',
            ],
        )
        self.assertEqual(len(logs.output), 4)

    async def test_vietnamese_length_boundary_and_normalized_ws_errors(self):
        text_2000 = 'ấ' * 2000
        text_2001 = 'ấ' * 2001
        client = WebsocketCommunicator(
            application, f'/ws/chat/{self.room.pk}/', headers=self.owner_headers
        )
        try:
            self.assertTrue((await client.connect())[0])
            await client.send_json_to({'content': text_2000})
            ws_msg = await client.receive_json_from()
            self.assertEqual(ws_msg['content'], text_2000)

            stored = await sync_to_async(lambda: Message.objects.get(pk=ws_msg['id']).content)()
            self.assertTrue(stored.startswith(PREFIX))
            self.assertGreater(len(stored), 2000)

            history = await sync_to_async(
                lambda: self.client_owner.get(f'/api/rooms/{self.room.pk}/messages/').json()
            )()
            self.assertEqual(history[0]['content'], text_2000)

            await client.send_json_to({'content': text_2001})
            too_long = await client.receive_json_from()
            self.assertEqual(too_long['error'], 'Nội dung tin nhắn tối đa 2000 ký tự.')

            await client.send_json_to({'content': '   '})
            blank_err = await client.receive_json_from()
            self.assertEqual(blank_err['error'], 'Nội dung tin nhắn không được để trống.')

            await client.send_json_to([])
            non_dict_err = await client.receive_json_from()
            self.assertEqual(non_dict_err['error'], 'Dữ liệu không hợp lệ.')

            self.assertEqual(await sync_to_async(Message.objects.count)(), 1)
        finally:
            await client.disconnect()

    def test_history_cursor_pagination(self):
        created = [
            message_service.send_message(self.owner, self.room.pk, content=f'msg-{i}')
            for i in range(1, 11)
        ]
        url = f'/api/rooms/{self.room.pk}/messages/'

        page1 = self.client_owner.get(f'{url}?limit=4').json()
        self.assertEqual([m['content'] for m in page1], ['msg-7', 'msg-8', 'msg-9', 'msg-10'])

        page2 = self.client_owner.get(f'{url}?limit=4&before_id={page1[0]["id"]}').json()
        self.assertEqual([m['content'] for m in page2], ['msg-3', 'msg-4', 'msg-5', 'msg-6'])

        page3 = self.client_owner.get(f'{url}?limit=4&before_id={page2[0]["id"]}').json()
        self.assertEqual([m['content'] for m in page3], ['msg-1', 'msg-2'])

        page4 = self.client_owner.get(f'{url}?limit=4&before_id={created[0].id}').json()
        self.assertEqual(page4, [])

        self.assertEqual(self.client_owner.get(f'{url}?before_id=abc').status_code, 400)
        self.assertEqual(self.client_owner.get(f'{url}?before_id=0').status_code, 400)
        self.assertEqual(self.client_owner.get(f'{url}?limit=0').status_code, 400)
        self.assertEqual(self.client_owner.get(f'{url}?limit=101').status_code, 400)

    def test_encryption_key_and_renderer_settings_validation(self):
        settings_path = str(Path(settings.BASE_DIR) / 'config' / 'settings.py')

        with patch.dict(os.environ, {'DJANGO_DEBUG': 'True'}, clear=True):
            ns = runpy.run_path(settings_path)
            expected = hashlib.sha256(ns['SECRET_KEY'].encode('utf-8')).digest()
            self.assertEqual(ns['CHAT_ENCRYPTION_KEY'], expected)
            self.assertEqual(len(ns['CHAT_ENCRYPTION_KEY']), 32)
            self.assertIn('rest_framework.renderers.BrowsableAPIRenderer', ns['REST_FRAMEWORK']['DEFAULT_RENDERER_CLASSES'])

        with patch.dict(os.environ, {'DJANGO_DEBUG': 'False', 'DJANGO_SECRET_KEY': 'prod-secret'}, clear=True):
            with self.assertRaises(RuntimeError):
                runpy.run_path(settings_path)

        with patch.dict(
            os.environ,
            {'DJANGO_DEBUG': 'False', 'DJANGO_SECRET_KEY': 'prod-secret', 'CHAT_ENCRYPTION_KEY': '   '},
            clear=True,
        ):
            with self.assertRaises(RuntimeError):
                runpy.run_path(settings_path)

        short_key = base64.urlsafe_b64encode(b'0' * 16).decode('ascii')
        with patch.dict(os.environ, {'DJANGO_DEBUG': 'True', 'CHAT_ENCRYPTION_KEY': short_key}, clear=True):
            with self.assertRaises(RuntimeError):
                runpy.run_path(settings_path)

        with patch.dict(os.environ, {'DJANGO_DEBUG': 'True', 'CHAT_ENCRYPTION_KEY': 'not-valid-base64!'}, clear=True):
            with self.assertRaises(RuntimeError):
                runpy.run_path(settings_path)

        valid_bytes = os.urandom(32)
        valid_key = base64.urlsafe_b64encode(valid_bytes).decode('ascii')
        with patch.dict(
            os.environ,
            {'DJANGO_DEBUG': 'False', 'DJANGO_SECRET_KEY': 'prod-secret', 'CHAT_ENCRYPTION_KEY': valid_key},
            clear=True,
        ):
            ns = runpy.run_path(settings_path)
            self.assertEqual(ns['CHAT_ENCRYPTION_KEY'], valid_bytes)
            self.assertEqual(ns['REST_FRAMEWORK']['DEFAULT_RENDERER_CLASSES'], ['rest_framework.renderers.JSONRenderer'])
            self.assertTrue(ns['SESSION_COOKIE_SECURE'])
            self.assertTrue(ns['CSRF_COOKIE_SECURE'])
            self.assertEqual(ns['SECURE_PROXY_SSL_HEADER'], ('HTTP_X_FORWARDED_PROTO', 'https'))

        with patch.dict(
            os.environ,
            {
                'DJANGO_DEBUG': 'False',
                'DJANGO_SECRET_KEY': 'prod-secret',
                'CHAT_ENCRYPTION_KEY': valid_key,
                'DJANGO_CORS_ORIGINS': 'https://pulsechat.vercel.app/',
            },
            clear=True,
        ):
            ns = runpy.run_path(settings_path)
            self.assertEqual(ns['SESSION_COOKIE_SAMESITE'], 'None')
            self.assertEqual(ns['CSRF_COOKIE_SAMESITE'], 'None')
            self.assertIn('https://pulsechat.vercel.app', ns['CSRF_TRUSTED_ORIGINS'])

        with patch.dict(
            os.environ,
            {
                'DJANGO_DEBUG': 'False',
                'DJANGO_SECRET_KEY': 'prod-secret',
                'CHAT_ENCRYPTION_KEY': valid_key,
                'DATABASE_URL': 'postgresql://chat_u:p%40ss%2F1@db.neon.tech:5432/chatdb',
                'REDIS_URL': 'rediss://default:secret@upstash.io:6379/0',
                'DJANGO_CSRF_TRUSTED_ORIGINS': 'https://app.vercel.app, https://chat.example.com ',
                'DJANGO_COOKIE_SAMESITE': 'None',
                'DJANGO_COOKIE_DOMAIN': '.example.com',
                'DJANGO_DB_CONN_MAX_AGE': '0',
            },
            clear=True,
        ):
            ns = runpy.run_path(settings_path)
            db = ns['DATABASES']['default']
            self.assertEqual(db['ENGINE'], 'django.db.backends.postgresql')
            self.assertEqual(db['NAME'], 'chatdb')
            self.assertEqual(db['USER'], 'chat_u')
            self.assertEqual(db['PASSWORD'], 'p@ss/1')
            self.assertEqual(db['HOST'], 'db.neon.tech')
            self.assertEqual(db['PORT'], '5432')
            self.assertEqual(db['CONN_MAX_AGE'], 0)
            self.assertTrue(db['CONN_HEALTH_CHECKS'])
            self.assertEqual(db['OPTIONS'], {'sslmode': 'require'})
            self.assertEqual(
                ns['CHANNEL_LAYERS']['default']['BACKEND'],
                'channels_redis.core.RedisChannelLayer',
            )
            self.assertEqual(
                ns['CHANNEL_LAYERS']['default']['CONFIG']['hosts'],
                ['rediss://default:secret@upstash.io:6379/0'],
            )
            self.assertEqual(
                ns['CSRF_TRUSTED_ORIGINS'],
                ['https://app.vercel.app', 'https://chat.example.com'],
            )
            self.assertEqual(ns['SESSION_COOKIE_SAMESITE'], 'None')
            self.assertEqual(ns['SESSION_COOKIE_DOMAIN'], '.example.com')

        with patch.dict(
            os.environ,
            {
                'DJANGO_DEBUG': 'False',
                'DJANGO_SECRET_KEY': 'prod-secret',
                'CHAT_ENCRYPTION_KEY': valid_key,
                'DATABASE_URL': 'mysql://root:p%40ss@mysql.example.com/chatdb?ssl-mode=REQUIRED',
            },
            clear=True,
        ):
            ns = runpy.run_path(settings_path)
            db = ns['DATABASES']['default']
            self.assertEqual(db['ENGINE'], 'django.db.backends.mysql')
            self.assertEqual(db['NAME'], 'chatdb')
            self.assertEqual(db['USER'], 'root')
            self.assertEqual(db['PASSWORD'], 'p@ss')
            self.assertEqual(db['HOST'], 'mysql.example.com')
            self.assertEqual(db['PORT'], '3306')
            self.assertEqual(db['OPTIONS']['charset'], 'utf8mb4')
            self.assertIn('ssl', db['OPTIONS'])

        with patch.dict(
            os.environ,
            {'DJANGO_DEBUG': 'True', 'DATABASE_URL': 'mysql://root:pw@127.0.0.1:3307/chatdb?ssl-mode=DISABLED'},
            clear=True,
        ):
            ns = runpy.run_path(settings_path)
            db = ns['DATABASES']['default']
            self.assertEqual(db['PORT'], '3307')
            self.assertNotIn('ssl', db['OPTIONS'])

        with patch.dict(os.environ, {'DJANGO_DEBUG': 'True', 'DATABASE_URL': 'oracle://u:p@h/db'}, clear=True):
            with self.assertRaises(RuntimeError):
                runpy.run_path(settings_path)

    def test_room_lookup_skips_member_prefetch_and_throttle_purges_expired(self):
        with self.assertNumQueries(1):
            found = room_db.find_for_member(self.owner, self.room.pk)
            self.assertEqual(found.pk, self.room.pk)
        with self.assertNumQueries(2):
            message_service.send_message(self.owner, self.room.pk, content='fast query')

        LoginThrottle.objects.create(
            key='expired-bucket',
            failures=5,
            expires_at=timezone.now() - timedelta(seconds=10),
        )
        throttle_db.record_failure('active-bucket', limit=5, seconds=300)
        self.assertFalse(LoginThrottle.objects.filter(key='expired-bucket').exists())
        self.assertEqual(LoginThrottle.objects.get(key='active-bucket').failures, 1)

    @override_settings(
        CORS_ALLOWED_ORIGINS=['https://pulsechat.vercel.app'],
        CSRF_COOKIE_SECURE=True,
        CSRF_COOKIE_SAMESITE='None',
    )
    def test_cors_middleware_preflight_and_allowlist(self):
        client = Client()
        preflight = client.options('/api/auth/session/', HTTP_ORIGIN='https://pulsechat.vercel.app')
        self.assertEqual(preflight.status_code, 204)
        self.assertEqual(preflight['Access-Control-Allow-Origin'], 'https://pulsechat.vercel.app')
        self.assertEqual(preflight['Access-Control-Allow-Credentials'], 'true')

        session = client.get('/api/auth/session/', HTTP_ORIGIN='https://pulsechat.vercel.app')
        self.assertIn('Origin', session.get('Vary', ''))
        self.assertIn('Cookie', session.get('Vary', ''))
        self.assertIn('csrftoken', session.cookies)
        if 'partitioned' in session.cookies['csrftoken']:
            self.assertTrue(session.cookies['csrftoken']['partitioned'])

        ok = client.get('/api/health/', HTTP_ORIGIN='https://pulsechat.vercel.app')
        self.assertEqual(ok['Access-Control-Allow-Origin'], 'https://pulsechat.vercel.app')

        denied = client.get('/api/health/', HTTP_ORIGIN='https://evil.example')
        self.assertNotIn('Access-Control-Allow-Origin', denied)

    def test_admin_console_requires_staff_role(self):
        User = get_user_model()
        staff = User.objects.create_user('adminuser', password='Admin-Secure-783!', is_staff=True)
        session = self.client_owner.get('/api/auth/session/').json()
        self.assertFalse(session['user']['is_admin'])

        anon = Client()
        blocked = anon.post(
            '/api/auth/login/',
            {'username': 'owner', 'password': 'Owner-Secure-783!', 'scope': 'admin'},
            content_type='application/json',
        )
        self.assertEqual(blocked.status_code, 403)
        self.assertIsNone(anon.get('/api/auth/session/').json()['user'])

        allowed = anon.post(
            '/api/auth/login/',
            {'username': staff.username, 'password': 'Admin-Secure-783!', 'scope': 'admin'},
            content_type='application/json',
        )
        self.assertEqual(allowed.status_code, 200)
        self.assertTrue(allowed.json()['user']['is_admin'])
