from .models import Room


def list_for_member(user):
    return Room.objects.filter(members=user).select_related('owner').prefetch_related('members')


def find_for_member(user, room_id, *, with_members=False):
    qs = Room.objects.filter(members=user, pk=room_id)
    if with_members:
        qs = qs.select_related('owner').prefetch_related('members')
    return qs.first()


def find_direct(direct_key):
    return Room.objects.filter(direct_key=direct_key).select_related('owner').prefetch_related('members').first()


def list_direct_room_ids(user):
    return {
        row['direct_key']: str(row['id'])
        for row in Room.objects.filter(members=user, is_direct=True, direct_key__isnull=False).values('direct_key', 'id')
    }


def create(*, owner, name):
    return Room.objects.create(owner=owner, name=name)


def create_direct(*, owner, name, direct_key):
    return Room.objects.create(owner=owner, name=name, is_direct=True, direct_key=direct_key)


def has_member(room, user):
    return room.members.filter(pk=user.pk).exists()


def add_member(room, user):
    room.members.add(user)


def list_member_ids(room_id):
    return [
        member_id
        for member_id in Room.objects.filter(pk=room_id).values_list('members__id', flat=True)
        if member_id is not None
    ]
