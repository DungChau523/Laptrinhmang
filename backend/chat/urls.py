from django.urls import path, re_path
from . import views
urlpatterns = [
    path('health/', views.health),
    re_path(r'^rooms/(?P<room>[a-zA-Z0-9_-]{1,50})/messages/$', views.history),
]

