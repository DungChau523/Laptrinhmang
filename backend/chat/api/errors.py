from functools import wraps
import logging
from django.http import JsonResponse
from rest_framework.exceptions import NotFound
from rest_framework.response import Response
from chat.service.errors import InvalidOperation, PermissionDenied, RoomNotFound, UserNotFound

logger = logging.getLogger(__name__)


def csrf_failure(request, reason=''):
    origin = request.headers.get('Origin', '')
    has_cookie = 'csrftoken' in request.COOKIES
    has_header = bool(request.headers.get('X-CSRFToken'))
    logger.warning(
        'CSRF failure on %s %s: %s (origin=%s, has_cookie=%s, has_header=%s)',
        request.method,
        request.path,
        reason,
        origin or '-',
        has_cookie,
        has_header,
    )
    if origin and not has_cookie and has_header:
        message = (
            'Phiên làm việc không hợp lệ do trình duyệt chặn cookie từ máy chủ. '
            'Vui lòng cho phép cookie bên thứ ba hoặc tải lại trang.'
        )
    else:
        message = 'Phiên làm việc không hợp lệ. Vui lòng tải lại trang.'
    return JsonResponse({'error': message, 'code': 'csrf_failed'}, status=403)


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
