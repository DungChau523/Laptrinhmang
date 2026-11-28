from django.db.models import Q
from .models import Friendship


def make_pair_key(user_a_id, user_b_id):
    return f'{min(user_a_id, user_b_id)}:{max(user_a_id, user_b_id)}'


def list_for_user(user):
    return (
        Friendship.objects
        .filter(Q(requester=user) | Q(addressee=user))
        .select_related('requester', 'addressee')
    )


def find_by_pair(pair_key):
    return Friendship.objects.filter(pair_key=pair_key).select_related('requester', 'addressee').first()


def find_by_id_for_user(friendship_id, user):
    return (
        Friendship.objects
        .filter(Q(requester=user) | Q(addressee=user), pk=friendship_id)
        .select_related('requester', 'addressee')
        .first()
    )


def create_request(*, requester, addressee, pair_key):
    return Friendship.objects.create(
        requester=requester,
        addressee=addressee,
        pair_key=pair_key,
        status=Friendship.STATUS_PENDING,
    )


def accept(friendship):
    friendship.status = Friendship.STATUS_ACCEPTED
    friendship.save(update_fields=['status', 'updated_at'])
    return friendship


def delete(friendship):
    friendship.delete()
