from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer


def revoke_session(session_key):
    if session_key:
        async_to_sync(get_channel_layer().group_send)(
            f'session.{session_key}', {'type': 'session.revoked'})
