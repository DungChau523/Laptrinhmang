from rest_framework import serializers


class MessageSerializer(serializers.Serializer):
    id = serializers.IntegerField(read_only=True)
    room = serializers.CharField(read_only=True)
    username = serializers.CharField(read_only=True)
    content = serializers.CharField(max_length=2000)
    created_at = serializers.DateTimeField(read_only=True)


class RoomSerializer(serializers.Serializer):
    id = serializers.UUIDField(read_only=True)
    name = serializers.CharField(max_length=80)
    owner = serializers.CharField(source='owner.username', read_only=True)
    members = serializers.SlugRelatedField(many=True, slug_field='username', read_only=True)
    is_direct = serializers.BooleanField(read_only=True)
    created_at = serializers.DateTimeField(read_only=True)


class AddMemberSerializer(serializers.Serializer):
    username = serializers.CharField(max_length=150)

