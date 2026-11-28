from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from chat.service import friends as friend_service
from ..errors import service_errors
from ..serializers import AddMemberSerializer


@api_view(['GET'])
@permission_classes([IsAuthenticated])
@service_errors
def list_friends(request):
    return Response(friend_service.list_relationships(request.user))


@api_view(['POST'])
@permission_classes([IsAuthenticated])
@service_errors
def send_request(request):
    serializer = AddMemberSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    row, auto_accepted = friend_service.send_request(
        request.user, username=serializer.validated_data['username']
    )
    message = (
        f'Hai bạn đã trở thành bạn bè!'
        if auto_accepted
        else f'Đã gửi lời mời kết bạn tới {row.addressee.username}.'
    )
    return Response(
        {
            'id': row.pk,
            'status': row.status,
            'auto_accepted': auto_accepted,
            'message': message,
            **friend_service.list_relationships(request.user),
        },
        status=200 if auto_accepted else 201,
    )


@api_view(['POST'])
@permission_classes([IsAuthenticated])
@service_errors
def accept_request(request, friendship_id):
    friend_service.accept_request(request.user, friendship_id)
    return Response(friend_service.list_relationships(request.user))


@api_view(['POST'])
@permission_classes([IsAuthenticated])
@service_errors
def reject_request(request, friendship_id):
    friend_service.reject_request(request.user, friendship_id)
    return Response(friend_service.list_relationships(request.user))


@api_view(['POST'])
@permission_classes([IsAuthenticated])
@service_errors
def remove_friend(request, friendship_id):
    friend_service.remove_friend(request.user, friendship_id)
    return Response(friend_service.list_relationships(request.user))
