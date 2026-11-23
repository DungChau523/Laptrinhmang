from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from chat.service import messages as message_service
from chat.service import rooms as room_service
from ..errors import service_errors
from ..serializers import AddMemberSerializer, MessageSerializer, RoomSerializer


@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
@service_errors
def rooms(request):
    if request.method == 'GET':
        return Response(RoomSerializer(room_service.list_rooms(request.user), many=True).data)
    serializer = RoomSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    room = room_service.create_room(request.user, name=serializer.validated_data['name'])
    return Response(RoomSerializer(room).data, status=201)


@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
@service_errors
def members(request, room):
    chat_room = room_service.get_member_room(request.user, room)
    if request.method == 'GET':
        return Response(RoomSerializer(chat_room).data)
    # Check permission before validating the payload, as in the original API.
    room_service.require_owner(request.user, chat_room)
    serializer = AddMemberSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    updated = room_service.add_member(request.user, room, username=serializer.validated_data['username'])
    return Response(RoomSerializer(updated).data, status=201)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
@service_errors
def history(request, room):
    messages = message_service.history(request.user, room)
    return Response(MessageSerializer(messages, many=True).data)
