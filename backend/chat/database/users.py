from django.contrib.auth import get_user_model
from django.db.models import Q
from .models import RegistrationEmail


def identity_exists(username, email):
    return (get_user_model().objects.filter(Q(username__iexact=username) | Q(email__iexact=email)).exists()
            or RegistrationEmail.objects.filter(email=email).exists())


def find_by_username(username):
    return get_user_model().objects.filter(username=username).first()


def register(user):
    user.save()
    RegistrationEmail.objects.create(email=user.email, user=user)
    return user


def find_active_by_username(username):
    return get_user_model().objects.filter(username=username, is_active=True).first()


def save(user):
    user.save()
    return user
