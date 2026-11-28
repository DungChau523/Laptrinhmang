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
    chat_room = room_service.get_member_room(
        request.user, room, with_members=(request.method == 'GET')
    )
    if request.method == 'GET':
        return Response(RoomSerializer(chat_room).data)
    # Check permission before validating the payload, as in the original API.
    room_service.require_owner(request.user, chat_room)
    serializer = AddMemberSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    updated = room_service.add_member(request.user, room, username=serializer.validated_data['username'])
    return Response(RoomSerializer(updated).data, status=201)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
@service_errors
def direct_chat(request):
    serializer = AddMemberSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    room, created = room_service.get_or_create_direct(
        request.user, username=serializer.validated_data['username']
    )
    return Response(RoomSerializer(room).data, status=201 if created else 200)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
@service_errors
def history(request, room):
    before_id = None
    raw_before = request.query_params.get('before_id')
    if raw_before is not None:
        try:
            before_id = int(raw_before)
        except ValueError:
            before_id = 0
        if before_id <= 0:
            return Response({'error': 'Tham số before_id không hợp lệ.'}, status=400)

    limit = 100
    raw_limit = request.query_params.get('limit')
    if raw_limit is not None:
        try:
            limit = int(raw_limit)
        except ValueError:
            limit = 0
        if not 1 <= limit <= 100:
            return Response({'error': 'Tham số limit phải từ 1 đến 100.'}, status=400)

    messages = message_service.history(request.user, room, limit=limit, before_id=before_id)
    return Response(MessageSerializer(messages, many=True).data)
