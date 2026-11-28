from django.contrib.auth import get_user_model
from django.db.models import Count
from .models import Friendship, Message, Room


def system_totals():
    User = get_user_model()
    return {
        'users': User.objects.count(),
        'active_users': User.objects.filter(is_active=True).count(),
        'staff_users': User.objects.filter(is_staff=True).count(),
        'rooms_group': Room.objects.filter(is_direct=False).count(),
        'rooms_direct': Room.objects.filter(is_direct=True).count(),
        'messages': Message.objects.count(),
        'encrypted_messages': Message.objects.filter(content__startswith='enc:v1:').count(),
        'friendships_accepted': Friendship.objects.filter(status=Friendship.STATUS_ACCEPTED).count(),
        'friendships_pending': Friendship.objects.filter(status=Friendship.STATUS_PENDING).count(),
    }


def room_metrics(limit=20):
    rows = (
        Room.objects.select_related('owner')
        .prefetch_related('members')
        .annotate(messages_count=Count('messages', distinct=True))
        .order_by('-messages_count', '-created_at')[:limit]
    )
    return [
        {
            'id': str(room.pk),
            'name': room.name,
            'is_direct': room.is_direct,
            'owner': room.owner.username,
            'members': [m.username for m in room.members.all()],
            'messages_count': room.messages_count,
            'created_at': room.created_at.isoformat(),
        }
        for room in rows
    ]
