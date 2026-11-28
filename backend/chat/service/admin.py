from django.conf import settings
from chat.database import stats as stats_db
from . import presence as presence_service


def get_overview():
    online = presence_service.list_online()
    db_engine = settings.DATABASES['default']['ENGINE'].rsplit('.', 1)[-1]
    channel_backend = settings.CHANNEL_LAYERS['default']['BACKEND'].rsplit('.', 1)[-1]
    return {
        'totals': stats_db.system_totals(),
        'presence': {
            'online_users': online,
            'online_count': len(online),
            'active_connections': presence_service.total_connections(),
        },
        'rooms': stats_db.room_metrics(),
        'system': {
            'debug': bool(settings.DEBUG),
            'db_engine': db_engine,
            'channel_layer': channel_backend,
            'encryption': 'AES-256-GCM (enc:v1:, Nonce 12B, AAD=Room UUID)',
            'allowed_hosts': list(settings.ALLOWED_HOSTS),
            'cors_origins': list(getattr(settings, 'CORS_ALLOWED_ORIGINS', [])),
            'csrf_trusted_origins': list(getattr(settings, 'CSRF_TRUSTED_ORIGINS', [])),
            'cookie_samesite': getattr(settings, 'SESSION_COOKIE_SAMESITE', 'Lax'),
            'cookie_secure': bool(getattr(settings, 'SESSION_COOKIE_SECURE', False)),
            'time_zone': settings.TIME_ZONE,
        },
    }
