# PulseChat — Realtime Messenger (Django + React)

Django REST Framework + Async Channels/Daphne, React/Vite (giao diện **PulseChat** + **AdminSF Console**). Hỗ trợ đăng ký/đăng nhập (Session Cookie + CSRF), kết bạn & chat riêng 1-1, tạo phòng nhóm, thêm thành viên bằng username, trạng thái trực tuyến realtime, tự động kết nối lại kèm tải bù lịch sử, thông báo tin nhắn mới, mã hóa tin nhắn **AES-256-GCM** khi lưu trữ và chat realtime chỉ dành cho thành viên.

[Hướng dẫn Docker local → production](LOCAL-TO-PRODUCTION.md): PostgreSQL + Redis + Nginx, cổng 18080. Cách chạy từ source bên dưới dùng SQLite và `InMemoryChannelLayer` (hoặc tự chuyển sang PostgreSQL/Redis khi đặt `DATABASE_URL` và `REDIS_URL`).

## Khởi động Backend (BE) và Frontend (FE)

Mở **2 terminal** tại thư mục gốc dự án.

### 1. Cài đặt lần đầu (chỉ chạy 1 lần trên máy mới)

```powershell
# Tạo môi trường ảo Python 3.14 & cài gói Backend
py -3.14 -m venv venv
.\venv\Scripts\python.exe -m pip install -r backend\requirements.txt
.\venv\Scripts\python.exe backend\manage.py migrate

# Cài gói Frontend (Node.js 24+)
cd frontend
npm ci
cd ..
```

### 2. Chạy Backend (Terminal 1 — cổng `8000`)

```powershell
.\venv\Scripts\python.exe backend\manage.py migrate
.\venv\Scripts\python.exe backend\manage.py runserver 127.0.0.1:8000
```

> **Tùy chọn khóa mã hóa riêng (local dev mặc định tự suy dẫn từ `SECRET_KEY`):**
> ```powershell
> $env:CHAT_ENCRYPTION_KEY = (.\venv\Scripts\python.exe -c "import os, base64; print(base64.urlsafe_b64encode(os.urandom(32)).decode())")
> .\venv\Scripts\python.exe backend\manage.py runserver 127.0.0.1:8000
> ```

### 3. Chạy Frontend (Terminal 2 — cổng `5173`)

```powershell
cd frontend
npm run dev
```

Mở **http://127.0.0.1:5173** (giữ nguyên hostname `127.0.0.1` khi đăng nhập để cookie phiên hoạt động đồng bộ).
- Vite proxy tự chuyển tiếp `/api/` và `/ws/` tới Backend `127.0.0.1:8000`.
- Sau khi đăng nhập có thể chuyển giữa **PulseChat** (tin nhắn, cài đặt) và **AdminSF Console** trực tiếp trên giao diện.
- Nhấn `Ctrl + C` ở từng terminal để dừng BE/FE.

> **macOS / Linux:** thay `py -3.14 -m venv venv` bằng `python3 -m venv venv` và thay `.\venv\Scripts\python.exe` bằng `./venv/bin/python`.

## Tạo phòng và thêm người dùng

1. Đăng ký tài khoản `alice` cùng email trong cửa sổ trình duyệt thường.
2. Mở cửa sổ ẩn danh hoặc trình duyệt khác, đăng ký `binh`. Hai tab cùng trình duyệt chia sẻ cookie đăng nhập nên không dùng để thử hai tài khoản độc lập.
3. Với `alice`, nhập tên phòng và bấm **Tạo phòng**. Người tạo tự động là chủ phòng và thành viên.
4. Trong phòng, nhập `binh` tại **Thêm bằng username**, bấm **Thêm thành viên**. Username phải tồn tại và khớp chính xác, có phân biệt hoa/thường.
5. Với `binh`, phòng xuất hiện trong danh sách trong khoảng 5 giây; bấm vào phòng để chat.
6. Người ngoài không thấy phòng, không đọc được lịch sử và không kết nối được WebSocket của phòng.
7. Chỉ chủ phòng thêm thành viên. Thêm trùng hoặc username không tồn tại sẽ báo lỗi. Người được thêm xem được lịch sử của phòng.
8. **Rời phòng** đóng WebSocket và hủy tải lịch sử, không xóa tư cách thành viên. Chưa có chức năng xóa thành viên/xóa phòng.

Đăng nhập dùng Django session cookie và CSRF. Server lấy danh tính người gửi từ session, không tin username do client gửi.
Đăng xuất đóng WebSocket của phiên đó. Danh sách phòng/thành viên cập nhật định kỳ 5 giây; tin nhắn đi qua WebSocket.

## Nâng cấp dữ liệu và Docker local

Migration mới tạo Room, quan hệ thành viên, sender và conversation cho Message. Tin nhắn ẩn danh cũ vẫn giữ trong database với conversation rỗng, không xuất hiện trong phòng mới. Không tự gán tin cũ vào tài khoản có cùng tên vì tên trước đây chưa được xác thực.

Migration `0003_loginthrottle_registrationemail` bổ sung bộ đếm đăng nhập và bảng giữ email đăng ký duy nhất. Cần chạy `migrate` khi cập nhật phiên bản này; tài khoản/tin nhắn cũ được giữ nguyên. Chỉ đăng ký mới yêu cầu email và username 3–40 ký tự.

Nếu chạy Docker, cập nhật theo thứ tự:

```powershell
docker compose build
docker compose run --rm backend python manage.py migrate
docker compose up -d --wait
```

Mở http://localhost:18080. Database Docker và database SQLite của bản chạy source độc lập.

## Kiến trúc backend

Backend được tách theo lớp trong Django app `chat`:

```text
backend/
├── config/                   # Settings và điểm vào HTTP/ASGI
└── chat/
    ├── api/                  # Giao tiếp HTTP và WebSocket
    │   ├── views/
    │   │   ├── auth.py       # Session, cookie, CSRF, đăng nhập/đăng xuất
    │   │   ├── rooms.py      # Endpoint phòng, thành viên, lịch sử
    │   │   └── health.py
    │   ├── serializers.py   # Kiểm tra payload, định dạng response
    │   ├── consumers.py     # WebSocket, kết nối và phát tin
    │   ├── errors.py        # Chuyển lỗi nghiệp vụ thành HTTP response
    │   ├── events.py        # Thông báo thu hồi phiên qua Channels
    │   ├── urls.py
    │   └── routing.py
    ├── service/              # Nghiệp vụ, phân quyền, mã hóa, transaction
    │   ├── auth.py
    │   ├── crypto.py         # Mã hóa/giải mã AES-256-GCM (Encryption-at-Rest)
    │   ├── rooms.py
    │   ├── messages.py
    │   └── errors.py        # Lỗi nghiệp vụ, không gắn HTTP status
    ├── database/             # Định nghĩa model và thao tác ORM
    │   ├── migrations/      # Lịch sử migration của app chat
    │   ├── models.py
    │   ├── users.py
    │   ├── rooms.py
    │   └── messages.py
    ├── models.py             # Import lại model để Django tự nhận diện
    └── tests/
        ├── test_api.py       # HTTP, CSRF, WebSocket
        └── test_service.py   # Nghiệp vụ không thông qua HTTP/WebSocket
```

Luồng gọi: **API → Service → Database**. Service không import DRF, view hoặc consumer; database không import service hay API.
API kiểm tra cấu trúc/độ dài payload bằng serializer, gọi service rồi định dạng kết quả. Serializer không lưu dữ liệu.
Service nhận dữ liệu đã được kiểm tra, xác định quyền thực hiện, điều phối thao tác database và quản lý transaction; chỉ lớp database chứa truy vấn ORM của chat.
Service xác thực dùng Django auth/forms để giữ các quy tắc mật khẩu và cơ chế kiểm tra tài khoản của Django; đây là kiến trúc phân lớp trong Django, không tách thành microservices.

Ví dụ thêm thành viên: `api/views/rooms.py` → `service/rooms.py:add_member` → `database/users.py` và `database/rooms.py`.
Ví dụ gửi tin: `api/consumers.py` → `service/messages.py:send_message` → `database/messages.py`; API phát kết quả qua Channels.

Đổi vị trí model không đổi app label `chat`, tên bảng hay schema, vì `chat/models.py` vẫn import các model để Django đăng ký. `MIGRATION_MODULES = {'chat': 'chat.database.migrations'}` trong settings chỉ định vị trí migration mới, áp dụng cả cấu hình source và Docker. Không cần migration mới cho lần refactor này. Endpoint và cách chạy source giữ nguyên.

## API

| Endpoint | Chức năng |
| --- | --- |
| GET /api/health/ | Kiểm tra HTTP |
| GET /api/presence/ | Danh sách username đang trực tuyến |
| GET /api/auth/session/ | Người đăng nhập và khởi tạo CSRF cookie |
| POST /api/auth/register/ | username, email, password, confirmPassword (vẫn nhận password1/password2 làm alias) |
| POST /api/auth/login/ | username, password |
| POST /api/auth/logout/ | Đăng xuất và thu hồi toàn bộ kết nối WebSocket của phiên |
| GET /api/friends/ | Danh sách bạn bè (kèm trạng thái `online` & `dm_room_id`), lời mời đến và lời mời đã gửi |
| POST /api/friends/requests/ | Gửi lời mời kết bạn theo username (tự chấp nhận nếu hai bên cùng gửi) |
| POST /api/friends/requests/{id}/accept/ | Chấp nhận lời mời kết bạn |
| POST /api/friends/requests/{id}/reject/ | Từ chối hoặc hủy lời mời kết bạn |
| POST /api/friends/{id}/remove/ | Hủy kết bạn |
| POST /api/direct/ | Mở hoặc tạo phòng nhắn tin riêng 1-1 duy nhất với một username |
| GET /api/rooms/ | Chỉ liệt kê phòng và cuộc trò chuyện 1-1 mình tham gia |
| POST /api/rooms/ | Tạo phòng nhóm với name (1–80 ký tự sau trim) |
| GET /api/rooms/{uuid}/members/ | Thông tin phòng và danh sách username |
| POST /api/rooms/{uuid}/members/ | Chủ phòng thêm username |
| GET /api/rooms/{uuid}/messages/ | Tối đa 100 tin gần nhất (cũ đến mới); hỗ trợ `?before_id=<id>&limit=<1..100>` |
| /ws/presence/ | WebSocket (async) theo dõi trạng thái trực tuyến (`presence_snapshot`, `presence_update`) và nhận thông báo tin nhắn mới (`message_notify`) |
| /ws/chat/{uuid}/ | WebSocket (async) với session cookie của thành viên |

Mọi POST phải có CSRF token hợp lệ. WebSocket gửi `{"content":"Xin chào!"}`; trả id, room, username, content, created_at hoặc error (chuỗi tiếng Việt thống nhất).
Tin nhắn tối đa 2000 ký tự. Tên phòng có thể trùng, định danh phòng là UUID riêng.

WebSocket trả thêm `is_own` để xác nhận tin đến từ chính kết nối gửi. Ô nhập được giữ và tạm khóa trong lúc chờ xác nhận; lỗi server/mất kết nối mở khóa và giữ nội dung để thử lại. Tin từ tab khác không xóa draft hiện tại. Người gửi vẫn được xác thực bằng session, không lấy từ query string.

Cấu hình hỗ trợ qua biến môi trường: `DJANGO_DEBUG`, `DJANGO_SECRET_KEY`, `DJANGO_ALLOWED_HOSTS`, `DJANGO_CSRF_TRUSTED_ORIGINS` (các danh sách phân cách bằng dấu phẩy), `CHAT_ENCRYPTION_KEY` (khóa AES-256 dạng URL-safe Base64, giải mã đúng 32 byte), `DATABASE_URL` (`postgresql://...` hoặc `mysql://...`, tự bật `CONN_HEALTH_CHECKS`, `utf8mb4` cho MySQL và SSL khi `DEBUG=False`, tùy chỉnh `DJANGO_DB_CONN_MAX_AGE`), `REDIS_URL` (`redis://` hoặc `rediss://`), `DJANGO_COOKIE_SAMESITE`, `DJANGO_COOKIE_DOMAIN`. Khi `DJANGO_DEBUG=False` phải cung cấp cả `DJANGO_SECRET_KEY` và `CHAT_ENCRYPTION_KEY`; khi `DJANGO_DEBUG=True` và chưa đặt `CHAT_ENCRYPTION_KEY`, hệ thống tự suy dẫn khóa dev 32 byte bằng `SHA-256(SECRET_KEY)`.

### Mã hóa tin nhắn (AES-256-GCM — Encryption-at-Rest)

- `chat/service/crypto.py` mã hóa nội dung tin nhắn bằng **AES-256-GCM** (nonce ngẫu nhiên 12 byte mỗi tin, `AAD = room UUID`) với định dạng `enc:v1:<urlsafe_base64(nonce_12B + ciphertext + tag_16B)>` trước khi lưu cột `TextField` trong DB.
- `chat/service/messages.py` mã hóa trong `send_message()` và giải mã trong `history()`. Tin nhắn cũ không có tiền tố `enc:v1:` vẫn đọc bình thường (tương thích ngược); bản mã hỏng/sai khóa/sai phòng (`InvalidTag`, `ValueError`) được ghi log và trả `[Không thể giải mã tin nhắn]` để không làm lỗi toàn bộ lịch sử.
- Tạo khóa 256-bit mới trên PowerShell: `.\venv\Scripts\python.exe -c "import os, base64; print(base64.urlsafe_b64encode(os.urandom(32)).decode())"`.

Đăng ký: username 3–40 ký tự `[a-zA-Z0-9_-]`, email hợp lệ, mật khẩu ít nhất 8 ký tự và đạt `AUTH_PASSWORD_VALIDATORS`. Trùng username/email trả 409; đăng ký thành công trả 201 và đăng nhập ngay.
Đăng nhập: sai tài khoản/mật khẩu trả chung 401; tài khoản vô hiệu hóa với mật khẩu đúng trả 403; thiếu/sai CSRF trả JSON 403.
Để tài khoản cũ không bị khóa ngoài ý muốn, đăng nhập vẫn nhận username/mật khẩu trước thời điểm siết quy tắc đăng ký.

[Đối chiếu các sequence và kiểm thử](docs/SEQUENCE-IMPLEMENTATION.md) · [Toàn bộ Sequence Diagrams (Mermaid)](docs/sequence-diagram.md).

## Kiểm tra

```powershell
.\venv\Scripts\python.exe backend\manage.py check
.\venv\Scripts\python.exe backend\manage.py test chat
cd frontend
npm test
npm run build
```

Trên Docker:

```powershell
docker compose exec backend python manage.py test chat
.\scripts\Test-Local.ps1
```

Script PowerShell tạo hai tài khoản thử ngẫu nhiên và một phòng thử, thêm thành viên rồi kiểm tra hai WebSocket thật qua Nginx và API lịch sử. Tài khoản, phòng và tin thử được giữ trong database; script đăng xuất khi xong.
Có thể dùng `-BaseUrl http://127.0.0.1:5173` để kiểm tra bản source đang chạy.
Oxlint native bị Windows Application Control chặn trên máy hiện tại; không coi việc build thành công là lint đã đạt.

## Giới hạn development

Đã hỗ trợ trạng thái trực tuyến realtime (`/ws/presence/`), thông báo tin nhắn mới (unread badge, toast, âm thanh & Browser Notification), tự động kết nối lại (exponential backoff + sự kiện `online` của trình duyệt) kèm tải bù tin nhắn bị lỡ, và phân trang lịch sử (`?before_id` & `?limit`). Chưa có giới hạn tốc độ gửi tin nhắn WebSocket, upload tệp đính kèm, reset password hay quản lý/xóa thành viên.
In-memory channel layer và presence theo tiến trình chỉ dành cho một worker. Docker dùng Redis và PostgreSQL nhưng vẫn là cấu hình local (DEBUG=True, secrets demo, HTTP). Trước production đa worker cần cấu hình secrets, HTTPS/WSS, host/origin, chuyển bảng presence sang Redis, backup và giám sát riêng.
