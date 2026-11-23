"""Local Docker lab: PostgreSQL + Redis. Not a production settings module."""
import os

from .settings import *  # noqa: F403

SECRET_KEY = os.environ['DJANGO_SECRET_KEY']
DEBUG = True
DATABASES = {
    'default': {
        'ENGINE': 'django.db.backends.postgresql',
        'NAME': os.environ['POSTGRES_DB'],
        'USER': os.environ['POSTGRES_USER'],
        'PASSWORD': os.environ['POSTGRES_PASSWORD'],
        'HOST': 'postgres',
        'PORT': '5432',
        'CONN_MAX_AGE': 0,
    }
}
CHANNEL_LAYERS = {
    'default': {
        'BACKEND': 'channels_redis.core.RedisChannelLayer',
        'CONFIG': {'hosts': ['redis://redis:6379/0']},
    }
}
