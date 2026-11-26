import uuid
from django.conf import settings
from django.db import models


class RegistrationEmail(models.Model):
    """Reserve normalized emails atomically for registrations through the API."""
    email = models.EmailField(unique=True)
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)


class LoginThrottle(models.Model):
    key = models.CharField(max_length=64, primary_key=True)
    failures = models.PositiveIntegerField(default=0)
    expires_at = models.DateTimeField(db_index=True)


class Room(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=80)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='owned_rooms')
    members = models.ManyToManyField(settings.AUTH_USER_MODEL, related_name='chat_rooms')
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f'{self.name} ({self.pk})'


class Message(models.Model):
    # Keep legacy anonymous messages without assigning them to new users/rooms.
    room = models.SlugField(max_length=50, db_index=True)
    username = models.CharField(max_length=150)
    conversation = models.ForeignKey(Room, null=True, blank=True, on_delete=models.CASCADE, related_name='messages')
    sender = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL)
    content = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['id']
        indexes = [
            models.Index(fields=['conversation', '-id'], name='chat_msg_conv_id_idx'),
        ]

    def __str__(self):
        return f'Message #{self.pk} in {self.room} by {self.username}'

