import logging

from cryptography.exceptions import InvalidTag

from chat.database import messages
from .crypto import decrypt_content, encrypt_content
from .rooms import get_member_room

logger = logging.getLogger(__name__)


def history(user, room_id, *, limit=100, before_id=None):
    room = get_member_room(user, room_id)
    room_aad = str(room.pk)
    rows = messages.recent_for_room(room, limit=limit, before_id=before_id)
    for msg in rows:
        try:
            msg.content = decrypt_content(msg.content, room_aad)
        except (InvalidTag, ValueError):
            logger.exception('Failed to decrypt message id=%s', msg.pk)
            msg.content = '[Không thể giải mã tin nhắn]'
    return rows


def send_message(user, room_id, *, content):
    room = get_member_room(user, room_id)
    encrypted = encrypt_content(content, str(room.pk))
    saved = messages.create(room=room, sender=user, content=encrypted)
    saved.content = content
    return saved
