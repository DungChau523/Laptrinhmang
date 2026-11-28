from threading import Lock

# ponytail: in-memory presence per process; move to Redis SET/HASH when scaling beyond 1 worker.
_lock = Lock()
_connections: dict[str, set[str]] = {}


def connect(username: str, channel_name: str) -> bool:
    """Register a channel for username. Returns True if user transitioned offline -> online."""
    with _lock:
        channels = _connections.setdefault(username, set())
        was_offline = len(channels) == 0
        channels.add(channel_name)
        return was_offline


def disconnect(username: str, channel_name: str) -> bool:
    """Unregister a channel for username. Returns True if user transitioned online -> offline."""
    with _lock:
        channels = _connections.get(username)
        if not channels:
            return False
        channels.discard(channel_name)
        if not channels:
            _connections.pop(username, None)
            return True
        return False


def is_online(username: str) -> bool:
    with _lock:
        return bool(_connections.get(username))


def list_online() -> list[str]:
    with _lock:
        return sorted(_connections.keys())


def total_connections() -> int:
    with _lock:
        return sum(len(channels) for channels in _connections.values())


def reset() -> None:
    with _lock:
        _connections.clear()
