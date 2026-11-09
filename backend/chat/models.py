from django.db import models

class Message(models.Model):
    room = models.SlugField(max_length=50, db_index=True)
    username = models.CharField(max_length=40)
    content = models.CharField(max_length=2000)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['id']

