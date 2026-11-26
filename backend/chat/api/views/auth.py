import json
from django.contrib.auth import login, logout
from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_GET, require_POST
from chat.service import auth
from chat.service.errors import (AccountConflict, AccountDisabled, AuthenticationFailed,
                                 InvalidOperation, TooManyLoginAttempts)
from ..events import revoke_session


def session_data(request):
    user = (
        {
            'username': request.user.username,
            'is_admin': bool(request.user.is_staff or request.user.is_superuser),
        }
        if request.user.is_authenticated
        else None
    )
    return {'user': user, 'csrfToken': get_token(request)}


@require_GET
def session(request):
    return JsonResponse(session_data(request))


def auth_payload(request):
    try:
        data = json.loads(request.body)
    except (ValueError, UnicodeDecodeError):
        return None
    if not isinstance(data, dict) or any(not isinstance(v, str) for v in data.values()):
        return None
    return data


@require_POST
@csrf_protect
def register(request):
    data = auth_payload(request)
    if data is None:
        return JsonResponse({'error': 'Dữ liệu không hợp lệ.'}, status=400)
    try:
        user = auth.register(data)
    except InvalidOperation as error:
        return JsonResponse({'error': error.detail}, status=400)
    except AccountConflict as error:
        return JsonResponse({'error': error.detail}, status=409)
    login(request, user)
    return JsonResponse({**session_data(request), 'id': user.pk, 'username': user.username,
                         'message': 'Đăng ký tài khoản thành công!'}, status=201)


@require_POST
@csrf_protect
def sign_in(request):
    data = auth_payload(request)
    if data is None:
        return JsonResponse({'error': 'Dữ liệu không hợp lệ.'}, status=400)
    try:
        user = auth.authenticate(data, client_address=request.META.get('REMOTE_ADDR', ''))
    except InvalidOperation as error:
        return JsonResponse({'error': error.detail}, status=400)
    except AuthenticationFailed as error:
        return JsonResponse({'error': error.detail}, status=401)
    except AccountDisabled as error:
        return JsonResponse({'error': error.detail}, status=403)
    except TooManyLoginAttempts as error:
        response = JsonResponse({'error': error.detail, 'retryAfter': error.retry_after}, status=429)
        response['Retry-After'] = str(error.retry_after)
        return response
    if data.get('scope') == 'admin' and not (user.is_staff or user.is_superuser):
        return JsonResponse({'error': 'Tài khoản này không có quyền quản trị viên.'}, status=403)
    login(request, user)
    return JsonResponse({**session_data(request), 'username': user.username})


@require_POST
@csrf_protect
def sign_out(request):
    session_key = request.session.session_key
    logout(request)
    revoke_session(session_key)
    return JsonResponse(session_data(request))
