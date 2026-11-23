"""Application errors; HTTP/WebSocket adapters choose response status codes."""


class ServiceError(Exception):
    def __init__(self, detail):
        self.detail = detail
        super().__init__(str(detail))


class RoomNotFound(ServiceError):
    def __init__(self):
        super().__init__('No Room matches the given query.')


class PermissionDenied(ServiceError):
    pass


class UserNotFound(ServiceError):
    pass


class InvalidOperation(ServiceError):
    pass


class AccountConflict(ServiceError):
    pass


class AuthenticationFailed(ServiceError):
    pass


class AccountDisabled(ServiceError):
    pass


class TooManyLoginAttempts(ServiceError):
    def __init__(self, retry_after):
        self.retry_after = retry_after
        super().__init__('Thử sai quá nhiều lần, vui lòng đợi 5 phút.')
