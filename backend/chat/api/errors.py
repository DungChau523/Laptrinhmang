from functools import wraps
from django.http import JsonResponse
from rest_framework.exceptions import NotFound
from rest_framework.response import Response
from chat.service.errors import InvalidOperation, PermissionDenied, RoomNotFound, UserNotFound


def csrf_failure(request, reason=''):
    return JsonResponse({'error': 'Phiên làm việc không hợp lệ. Vui lòng tải lại trang.',
                         'code': 'csrf_failed'}, status=403)


def service_errors(view):
    """Keep existing HTTP error shapes outside the business layer."""
    @wraps(view)
    def wrapped(*args, **kwargs):
        try:
            return view(*args, **kwargs)
        except RoomNotFound as error:
            raise NotFound(error.detail) from error
        except PermissionDenied as error:
            return Response({'error': error.detail}, status=403)
        except UserNotFound as error:
            return Response({'error': error.detail}, status=404)
        except InvalidOperation as error:
            return Response({'error': error.detail}, status=400)
    return wrapped
