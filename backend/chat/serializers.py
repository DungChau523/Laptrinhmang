from rest_framework import serializers
from .models import Message

class MessageSerializer(serializers.ModelSerializer):
    class Meta:
        model = Message
        fields = ['id', 'room', 'username', 'content', 'created_at']
        read_only_fields = ['id', 'room', 'created_at']

