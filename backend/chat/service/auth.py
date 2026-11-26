from django.contrib.auth import authenticate as django_authenticate, get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from chat.database import users
from .auth_validation import LoginForm, RegistrationForm
from .errors import AccountConflict, AccountDisabled, AuthenticationFailed, InvalidOperation


def register(data):
    # Accept the previous password1/password2 keys as aliases.
    data = {**data, 'password': data.get('password', data.get('password1')),
            'confirmPassword': data.get('confirmPassword', data.get('password2'))}
    form = RegistrationForm(data)
    if not form.is_valid():
        raise InvalidOperation(dict(form.errors))
    values = form.cleaned_data
    conflict = 'Tên đăng nhập hoặc email đã được sử dụng.'
    if users.identity_exists(values['username'], values['email']):
        raise AccountConflict(conflict)
    user = get_user_model()(username=values['username'], email=values['email'])
    try:
        validate_password(values['password'], user)
    except ValidationError as error:
        raise InvalidOperation(error.messages) from error
    user.set_password(values['password'])
    try:
        with transaction.atomic():
            return users.register(user)
    except IntegrityError as error:
        raise AccountConflict(conflict) from error


def authenticate(data, *, client_address=''):
    form = LoginForm(data)
    if not form.is_valid():
        raise InvalidOperation(dict(form.errors))
    username, password = form.cleaned_data['username'], form.cleaned_data['password']
    # Existing accounts remain usable even if created before the new 3–40 rule.
    user = django_authenticate(username=username, password=password)
    if user is not None:
        return user
    candidate = users.find_by_username(username)
    if candidate is not None and not candidate.is_active and candidate.check_password(password):
        raise AccountDisabled('Tài khoản của bạn đã bị khóa hoặc vô hiệu hóa.')
    raise AuthenticationFailed('Tên đăng nhập hoặc mật khẩu không chính xác.')

