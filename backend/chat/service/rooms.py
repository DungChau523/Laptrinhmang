from django.db import transaction
from chat.database import rooms, users
from .errors import InvalidOperation, PermissionDenied, RoomNotFound, UserNotFound


def list_rooms(user):
    return rooms.list_for_member(user)


def get_member_room(user, room_id, *, with_members=False):
    room = rooms.find_for_member(user, room_id, with_members=with_members)
    if room is None:
        raise RoomNotFound()
    return room


def require_owner(user, room):
    if room.owner_id != user.pk:
        raise PermissionDenied('Chỉ chủ phòng được thêm thành viên.')


@transaction.atomic
def create_room(user, *, name):
    room = rooms.create(owner=user, name=name)
    rooms.add_member(room, user)
    return room


def add_member(user, room_id, *, username):
    room = get_member_room(user, room_id)
    require_owner(user, room)
    target = users.find_active_by_username(username)
    if target is None:
        raise UserNotFound('Không tìm thấy username. Người này cần đăng ký trước.')
    if rooms.has_member(room, target):
        raise InvalidOperation('Người dùng đã là thành viên của phòng.')
    rooms.add_member(room, target)
    return room
