from rest_framework.decorators import api_view
from rest_framework.response import Response
from .models import Message
from .serializers import MessageSerializer

@api_view(['GET'])
def health(request):
    return Response({'status': 'ok'})

@api_view(['GET'])
def history(request, room):
    messages = list(Message.objects.filter(room=room).order_by('-id')[:100])
    return Response(MessageSerializer(messages[::-1], many=True).data)

