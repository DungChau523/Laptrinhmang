from unittest.mock import patch
from django.contrib.auth import get_user_model
from django.test import TestCase
from chat.database.models import Message, Room
from chat.service import messages, rooms
from chat.service.errors import PermissionDenied, RoomNotFound


class ServiceTests(TestCase):
    def setUp(self):
        self.owner = get_user_model().objects.create_user('owner')
        self.member = get_user_model().objects.create_user('member')
        self.outsider = get_user_model().objects.create_user('outsider')

    def test_room_creation_rolls_back_if_adding_owner_fails(self):
        with patch('chat.service.rooms.rooms.add_member', side_effect=RuntimeError('Database failure')):
            with self.assertRaises(RuntimeError):
                rooms.create_room(self.owner, name='Rollback')
        self.assertFalse(Room.objects.exists())

    def test_membership_permissions_apply_without_http(self):
        room = rooms.create_room(self.owner, name='Team')
        self.assertTrue(room.members.filter(pk=self.owner.pk).exists())
        rooms.add_member(self.owner, room.pk, username=self.member.username)
        with self.assertRaises(PermissionDenied):
            rooms.add_member(self.member, room.pk, username=self.outsider.username)
        with self.assertRaises(RoomNotFound):
            rooms.add_member(self.outsider, room.pk, username=self.outsider.username)
        self.assertFalse(room.members.filter(pk=self.outsider.pk).exists())

    def test_message_access_and_identity_apply_without_websocket(self):
        room = rooms.create_room(self.owner, name='Private')
        rooms.add_member(self.owner, room.pk, username=self.member.username)
        saved = messages.send_message(self.member, room.pk, content='Hello')
        self.assertEqual(saved.sender, self.member)
        self.assertEqual(saved.username, self.member.username)
        self.assertEqual(messages.history(self.owner, room.pk), [saved])
        with self.assertRaises(RoomNotFound):
            messages.history(self.outsider, room.pk)
        with self.assertRaises(RoomNotFound):
            messages.send_message(self.outsider, room.pk, content='Not allowed')
        room.members.remove(self.member)
        with self.assertRaises(RoomNotFound):
            messages.send_message(self.member, room.pk, content='No longer a member')
        self.assertEqual(Message.objects.count(), 1)
