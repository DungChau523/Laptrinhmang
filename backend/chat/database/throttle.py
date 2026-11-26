import math
from datetime import timedelta
from django.db import transaction
from django.db.models import F
from django.utils import timezone
from .models import LoginThrottle


def retry_after(key, limit):
    now = timezone.now()
    bucket = LoginThrottle.objects.filter(key=key, failures__gte=limit, expires_at__gt=now).first()
    return max(1, math.ceil((bucket.expires_at - now).total_seconds())) if bucket else 0


@transaction.atomic
def record_failure(key, limit, seconds):
    now = timezone.now()
    expiry = now + timedelta(seconds=seconds)
    LoginThrottle.objects.filter(expires_at__lte=now).delete()
    _, created = LoginThrottle.objects.get_or_create(
        key=key, defaults={'failures': 1, 'expires_at': expiry}
    )
    if not created:
        LoginThrottle.objects.filter(key=key).update(failures=F('failures') + 1)
        LoginThrottle.objects.filter(key=key, failures=limit).update(expires_at=expiry)


def clear(key):
    LoginThrottle.objects.filter(key=key).delete()
