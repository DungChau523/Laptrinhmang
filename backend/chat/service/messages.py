from chat.database import messages
from .rooms import get_member_room


def history(user, room_id):
    room = get_member_room(user, room_id)
    return messages.recent_for_room(room)


def send_message(user, room_id, *, content):
    room = get_member_room(user, room_id)
    return messages.create(room=room, sender=user, content=content)
