from django.contrib import admin
from .models import Friendship, Message, Room


@admin.register(Room)
class RoomAdmin(admin.ModelAdmin):
    list_display = ('id', 'name', 'owner', 'is_direct', 'created_at')
    list_filter = ('is_direct',)
    search_fields = ('name', 'owner__username')


@admin.register(Friendship)
class FriendshipAdmin(admin.ModelAdmin):
    list_display = ('id', 'requester', 'addressee', 'status', 'updated_at')
    list_filter = ('status',)
    search_fields = ('requester__username', 'addressee__username')


@admin.register(Message)
class MessageAdmin(admin.ModelAdmin):
    list_display = ('id', 'room', 'username', 'created_at')
    list_filter = ('room',)
    search_fields = ('username', 'room')
    readonly_fields = ('created_at',)
