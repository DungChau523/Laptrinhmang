from django.db import IntegrityError, transaction
from chat.database import friends as friends_db
from chat.database import rooms as rooms_db
from chat.database import users
from chat.database.models import Friendship
from . import presence
from .errors import InvalidOperation, PermissionDenied, UserNotFound


def list_relationships(user):
    rows = friends_db.list_for_user(user)
    dm_map = rooms_db.list_direct_room_ids(user)
    friends = []
    incoming = []
    outgoing = []

    for row in rows:
        other = row.addressee if row.requester_id == user.pk else row.requester
        if row.status == Friendship.STATUS_ACCEPTED:
            friends.append({
                'id': row.pk,
                'username': other.username,
                'online': presence.is_online(other.username),
                'since': row.updated_at.isoformat(),
                'dm_room_id': dm_map.get(row.pair_key),
            })
        elif row.addressee_id == user.pk:
            incoming.append({
                'id': row.pk,
                'username': row.requester.username,
                'created_at': row.created_at.isoformat(),
            })
        else:
            outgoing.append({
                'id': row.pk,
                'username': row.addressee.username,
                'created_at': row.created_at.isoformat(),
            })

    return {
        'friends': friends,
        'incoming': incoming,
        'outgoing': outgoing,
    }


def send_request(user, *, username):
    target = users.find_active_by_username(username)
    if target is None:
        raise UserNotFound('Không tìm thấy username. Người này cần đăng ký trước.')
    if target.pk == user.pk:
        raise InvalidOperation('Bạn không thể tự kết bạn với chính mình.')

    key = friends_db.make_pair_key(user.pk, target.pk)
    existing = friends_db.find_by_pair(key)
    if existing is not None:
        if existing.status == Friendship.STATUS_ACCEPTED:
            raise InvalidOperation('Hai bạn đã là bạn bè.')
        if existing.requester_id == user.pk:
            raise InvalidOperation('Bạn đã gửi lời mời kết bạn cho người này rồi.')
        # Reverse pending request exists: auto-accept immediately.
        accepted = friends_db.accept(existing)
        return accepted, True

    try:
        with transaction.atomic():
            created = friends_db.create_request(requester=user, addressee=target, pair_key=key)
            return created, False
    except IntegrityError as exc:
        raise InvalidOperation('Lời mời kết bạn đã tồn tại.') from exc


def accept_request(user, friendship_id):
    row = friends_db.find_by_id_for_user(friendship_id, user)
    if row is None:
        raise UserNotFound('Không tìm thấy lời mời kết bạn.')
    if row.status != Friendship.STATUS_PENDING:
        raise InvalidOperation('Lời mời kết bạn đã được xử lý.')
    if row.addressee_id != user.pk:
        raise PermissionDenied('Chỉ người nhận mới có thể chấp nhận lời mời kết bạn.')
    return friends_db.accept(row)


def reject_request(user, friendship_id):
    row = friends_db.find_by_id_for_user(friendship_id, user)
    if row is None:
        raise UserNotFound('Không tìm thấy lời mời kết bạn.')
    if row.status != Friendship.STATUS_PENDING:
        raise InvalidOperation('Lời mời kết bạn đã được xử lý.')
    friends_db.delete(row)


def remove_friend(user, friendship_id):
    row = friends_db.find_by_id_for_user(friendship_id, user)
    if row is None:
        raise UserNotFound('Không tìm thấy bạn bè.')
    if row.status != Friendship.STATUS_ACCEPTED:
        raise InvalidOperation('Hai người hiện chưa phải bạn bè.')
    friends_db.delete(row)
