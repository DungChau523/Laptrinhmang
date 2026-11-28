from django.db import IntegrityError, transaction
from chat.database import friends as friends_db
from chat.database import rooms, users
from .errors import InvalidOperation, PermissionDenied, RoomNotFound, UserNotFound


def list_rooms(user):
    return rooms.list_for_member(user)


def list_member_ids(room_id):
    return rooms.list_member_ids(room_id)


def get_member_room(user, room_id, *, with_members=False):
    room = rooms.find_for_member(user, room_id, with_members=with_members)
    if room is None:
        raise RoomNotFound()
    return room


def require_owner(user, room):
    if room.is_direct:
        raise InvalidOperation('Không thể thêm thành viên vào cuộc trò chuyện riêng.')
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


def get_or_create_direct(user, *, username):
    target = users.find_active_by_username(username)
    if target is None:
        raise UserNotFound('Không tìm thấy username. Người này cần đăng ký trước.')
    if target.pk == user.pk:
        raise InvalidOperation('Bạn không thể tự nhắn tin riêng với chính mình.')
    key = friends_db.make_pair_key(user.pk, target.pk)
    existing = rooms.find_direct(key)
    if existing is not None:
        return existing, False
    label = f'{user.username} & {target.username}'[:80]
    try:
        with transaction.atomic():
            room = rooms.create_direct(owner=user, name=label, direct_key=key)
            rooms.add_member(room, user)
            rooms.add_member(room, target)
            return rooms.find_direct(key), True
    except IntegrityError:
        existing = rooms.find_direct(key)
        if existing is not None:
            return existing, False
        raise
