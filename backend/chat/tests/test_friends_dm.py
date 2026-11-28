import json
from django.contrib.auth import get_user_model
from django.test import Client, TestCase
from chat.database.models import Message
from chat.service import messages as message_service


class FriendsAndDirectChatTests(TestCase):
    def setUp(self):
        User = get_user_model()
        self.alice = User.objects.create_user('alice', email='alice@example.com', password='StrongPassword!234')
        self.binh = User.objects.create_user('binh', email='binh@example.com', password='StrongPassword!234')
        self.charlie = User.objects.create_user('charlie', email='charlie@example.com', password='StrongPassword!234')
        self.alice_client = Client()
        self.binh_client = Client()
        self.charlie_client = Client()
        self.alice_client.force_login(self.alice)
        self.binh_client.force_login(self.binh)
        self.charlie_client.force_login(self.charlie)

    def post_json(self, client, url, payload=None):
        return client.post(url, json.dumps(payload or {}), content_type='application/json')

    def test_friend_request_accept_and_remove_flow(self):
        # Cannot add self or nonexistent user
        self.assertEqual(self.post_json(self.alice_client, '/api/friends/requests/', {'username': 'alice'}).status_code, 400)
        self.assertEqual(self.post_json(self.alice_client, '/api/friends/requests/', {'username': 'ghost'}).status_code, 404)

        # Alice sends request to Binh
        created = self.post_json(self.alice_client, '/api/friends/requests/', {'username': 'binh'})
        self.assertEqual(created.status_code, 201)
        req_id = created.json()['id']
        self.assertEqual([r['username'] for r in created.json()['outgoing']], ['binh'])

        # Duplicate outgoing request rejected
        self.assertEqual(self.post_json(self.alice_client, '/api/friends/requests/', {'username': 'binh'}).status_code, 400)

        # Requester cannot accept their own outgoing request
        self.assertEqual(self.post_json(self.alice_client, f'/api/friends/requests/{req_id}/accept/').status_code, 403)

        # Binh sees incoming request and accepts
        binh_list = self.binh_client.get('/api/friends/').json()
        self.assertEqual([r['username'] for r in binh_list['incoming']], ['alice'])

        accepted = self.post_json(self.binh_client, f'/api/friends/requests/{req_id}/accept/')
        self.assertEqual(accepted.status_code, 200)
        self.assertEqual([f['username'] for f in accepted.json()['friends']], ['alice'])
        self.assertEqual(accepted.json()['incoming'], [])

        # Both see each other in friends
        alice_list = self.alice_client.get('/api/friends/').json()
        self.assertEqual([f['username'] for f in alice_list['friends']], ['binh'])

        # Unfriend removes from both sides
        removed = self.post_json(self.alice_client, f'/api/friends/{req_id}/remove/')
        self.assertEqual(removed.status_code, 200)
        self.assertEqual(removed.json()['friends'], [])
        self.assertEqual(self.binh_client.get('/api/friends/').json()['friends'], [])

    def test_reverse_friend_request_auto_accepts_and_reject_cancels(self):
        res1 = self.post_json(self.alice_client, '/api/friends/requests/', {'username': 'binh'})
        self.assertEqual(res1.status_code, 201)

        # Binh sends request back to Alice -> auto-accepted
        res2 = self.post_json(self.binh_client, '/api/friends/requests/', {'username': 'alice'})
        self.assertEqual(res2.status_code, 200)
        self.assertTrue(res2.json()['auto_accepted'])
        self.assertEqual([f['username'] for f in res2.json()['friends']], ['alice'])

        # Reject/cancel pending request
        res3 = self.post_json(self.alice_client, '/api/friends/requests/', {'username': 'charlie'})
        self.assertEqual(res3.status_code, 201)
        cid = res3.json()['id']
        rejected = self.post_json(self.charlie_client, f'/api/friends/requests/{cid}/reject/')
        self.assertEqual(rejected.status_code, 200)
        self.assertEqual(rejected.json()['incoming'], [])
        self.assertEqual(self.alice_client.get('/api/friends/').json()['outgoing'], [])

    def test_direct_chat_is_idempotent_isolated_and_encrypted(self):
        # Cannot DM self or unknown user
        self.assertEqual(self.post_json(self.alice_client, '/api/direct/', {'username': 'alice'}).status_code, 400)
        self.assertEqual(self.post_json(self.alice_client, '/api/direct/', {'username': 'nobody'}).status_code, 404)

        # Alice starts DM with Binh (even without creating a room manually)
        dm1 = self.post_json(self.alice_client, '/api/direct/', {'username': 'binh'})
        self.assertEqual(dm1.status_code, 201)
        data1 = dm1.json()
        self.assertTrue(data1['is_direct'])
        self.assertEqual(set(data1['members']), {'alice', 'binh'})

        # Binh opens DM with Alice -> gets exact same room UUID (200)
        dm2 = self.post_json(self.binh_client, '/api/direct/', {'username': 'alice'})
        self.assertEqual(dm2.status_code, 200)
        self.assertEqual(dm2.json()['id'], data1['id'])

        # Cannot add a 3rd member to a DM room
        add3 = self.post_json(
            self.alice_client,
            f"/api/rooms/{data1['id']}/members/",
            {'username': 'charlie'},
        )
        self.assertEqual(add3.status_code, 400)

        # Encrypted message storage + history works, outsider blocked
        saved = message_service.send_message(self.alice, data1['id'], content='Tin nhắn riêng mật!')
        raw = Message.objects.get(pk=saved.pk)
        self.assertTrue(raw.content.startswith('enc:v1:'))

        binh_hist = self.binh_client.get(f"/api/rooms/{data1['id']}/messages/")
        self.assertEqual(binh_hist.status_code, 200)
        self.assertEqual([m['content'] for m in binh_hist.json()], ['Tin nhắn riêng mật!'])

        charlie_hist = self.charlie_client.get(f"/api/rooms/{data1['id']}/messages/")
        self.assertEqual(charlie_hist.status_code, 404)

        # Once friends, GET /api/friends/ exposes dm_room_id
        r = self.post_json(self.alice_client, '/api/friends/requests/', {'username': 'binh'}).json()
        self.post_json(self.binh_client, f"/api/friends/requests/{r['id']}/accept/")
        friends_payload = self.alice_client.get('/api/friends/').json()
        self.assertEqual(friends_payload['friends'][0]['dm_room_id'], data1['id'])
