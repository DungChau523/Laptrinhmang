from django.conf import settings
from django.http import HttpResponse
from django.utils.cache import patch_vary_headers


class CorsMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        origin = request.headers.get('Origin')
        allowed = bool(origin and origin in settings.CORS_ALLOWED_ORIGINS)
        if request.method == 'OPTIONS' and allowed:
            response = HttpResponse(status=204)
        else:
            response = self.get_response(request)
        if allowed:
            response['Access-Control-Allow-Origin'] = origin
            response['Access-Control-Allow-Credentials'] = 'true'
            response['Access-Control-Allow-Headers'] = 'Content-Type, X-CSRFToken, X-CSRF-Proof, Authorization'
            response['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS'
            patch_vary_headers(response, ('Origin',))
        # Mark cross-site SameSite=None; Secure cookies as Partitioned (CHIPS) so
        # browsers blocking third-party cookies still persist session & CSRF cookies.
        for morsel in response.cookies.values():
            if (
                str(morsel.get('samesite', '')).lower() == 'none'
                and morsel.get('secure')
                and 'partitioned' in morsel
            ):
                morsel['partitioned'] = True
        return response
