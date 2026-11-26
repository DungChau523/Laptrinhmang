from django.contrib import admin
from .models import Message, Room


@admin.register(Room)
class RoomAdmin(admin.ModelAdmin):
    list_display = ('id', 'name', 'owner', 'created_at')
    search_fields = ('name', 'owner__username')


@admin.register(Message)
class MessageAdmin(admin.ModelAdmin):
    list_display = ('id', 'room', 'username', 'created_at')
    list_filter = ('room',)
    search_fields = ('username', 'room')
    readonly_fields = ('created_at',)
