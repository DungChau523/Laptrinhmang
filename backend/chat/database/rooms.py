from .models import Room


def list_for_member(user):
    return Room.objects.filter(members=user).select_related('owner').prefetch_related('members')


def find_for_member(user, room_id, *, with_members=False):
    qs = Room.objects.filter(members=user, pk=room_id)
    if with_members:
        qs = qs.select_related('owner').prefetch_related('members')
    return qs.first()


def create(*, owner, name):
    return Room.objects.create(owner=owner, name=name)


def has_member(room, user):
    return room.members.filter(pk=user.pk).exists()


def add_member(room, user):
    room.members.add(user)
