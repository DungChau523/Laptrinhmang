from .models import Message


def recent_for_room(room, limit=100):
    messages = list(Message.objects.filter(conversation=room).order_by('-id')[:limit])
    return messages[::-1]


def create(*, room, sender, content):
    return Message.objects.create(
        room=str(room.pk), conversation=room, sender=sender,
        username=sender.username, content=content,
    )
