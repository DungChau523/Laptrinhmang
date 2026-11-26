from .models import Message


def recent_for_room(room, *, limit=100, before_id=None):
    qs = Message.objects.filter(conversation=room)
    if before_id is not None:
        qs = qs.filter(id__lt=before_id)
    messages = list(qs.order_by('-id')[:limit])
    return messages[::-1]


def create(*, room, sender, content):
    return Message.objects.create(
        room=str(room.pk), conversation=room, sender=sender,
        username=sender.username, content=content,
    )
