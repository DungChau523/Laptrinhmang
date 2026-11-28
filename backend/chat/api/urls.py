from django.urls import path
from .views import auth, friends, health, rooms

urlpatterns = [
    path('health/', health.health),
    path('presence/', health.presence),
    path('admin/overview/', health.admin_overview),
    path('auth/session/', auth.session),
    path('auth/register/', auth.register),
    path('auth/login/', auth.sign_in),
    path('auth/logout/', auth.sign_out),
    path('rooms/', rooms.rooms),
    path('rooms/<uuid:room>/members/', rooms.members),
    path('rooms/<uuid:room>/messages/', rooms.history),
    path('direct/', rooms.direct_chat),
    path('friends/', friends.list_friends),
    path('friends/requests/', friends.send_request),
    path('friends/requests/<int:friendship_id>/accept/', friends.accept_request),
    path('friends/requests/<int:friendship_id>/reject/', friends.reject_request),
    path('friends/<int:friendship_id>/remove/', friends.remove_friend),
]

