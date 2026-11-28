from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from chat.service import admin as admin_service
from chat.service import presence as presence_service


@api_view(['GET'])
def health(request):
    return Response({'status': 'ok'})


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def presence(request):
    return Response({'online': presence_service.list_online()})


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def admin_overview(request):
    if not (request.user.is_staff or request.user.is_superuser):
        return Response({'error': 'Chỉ quản trị viên mới có quyền truy cập.'}, status=403)
    return Response(admin_service.get_overview())
