from django.urls import path
from .views import auth, health, rooms

urlpatterns = [
    path('health/', health.health),
    path('auth/session/', auth.session),
    path('auth/register/', auth.register),
    path('auth/login/', auth.sign_in),
    path('auth/logout/', auth.sign_out),
    path('rooms/', rooms.rooms),
    path('rooms/<uuid:room>/members/', rooms.members),
    path('rooms/<uuid:room>/messages/', rooms.history),
]

