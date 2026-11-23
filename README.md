# Realtime Chat — Django + React

Django REST Framework + Channels/Daphne, React/Vite. Có đăng ký/đăng nhập, tạo phòng, thêm tài khoản bằng username và chat realtime chỉ dành cho thành viên.

[Hướng dẫn Docker local → production](LOCAL-TO-PRODUCTION.md): PostgreSQL + Redis + Nginx, cổng 18080. Cách chạy source bên dưới dùng SQLite và channel layer trong bộ nhớ.

## Chạy từ source trên Windows

Terminal 1 tại thư mục gốc:

```powershell
.\venv\Scripts\python.exe -m pip install -r backend\requirements.txt
.\venv\Scripts\python.exe backend\manage.py migrate
.\venv\Scripts\python.exe backend\manage.py runserver 127.0.0.1:8000
```

Terminal 2:

```powershell
cd frontend
npm ci
npm run dev
```

Mở http://127.0.0.1:5173. Dùng cùng hostname nhất quán khi đăng nhập.
Máy hiện tại đã có venv; trên máy mới tạo bằng `py -3.14 -m venv venv`.
Môi trường đã dùng: Python 3.14 và Node.js 24. Vite proxy chuyển tiếp /api/ và /ws/ tới Django.
Dừng server bằng Ctrl+C trong mỗi terminal.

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
    ├── service/              # Nghiệp vụ, phân quyền, transaction
    │   ├── auth.py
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
| GET /api/auth/session/ | Người đăng nhập và khởi tạo CSRF cookie |
| POST /api/auth/register/ | username, email, password, confirmPassword (vẫn nhận password1/password2 làm alias) |
| POST /api/auth/login/ | username, password |
| POST /api/auth/logout/ | Đăng xuất |
| GET /api/rooms/ | Chỉ liệt kê phòng mình tham gia |
| POST /api/rooms/ | Tạo phòng với name (1–80 ký tự sau trim) |
| GET /api/rooms/{uuid}/members/ | Thông tin phòng và danh sách username |
| POST /api/rooms/{uuid}/members/ | Chủ phòng thêm username |
| GET /api/rooms/{uuid}/messages/ | 100 tin gần nhất, cũ đến mới |
| /ws/chat/{uuid}/ | WebSocket với session cookie của thành viên |

Mọi POST phải có CSRF token hợp lệ. WebSocket gửi `{"content":"Xin chào!"}`; trả id, room, username, content, created_at hoặc error.
Tin nhắn tối đa 2000 ký tự. Tên phòng có thể trùng, định danh phòng là UUID riêng.

WebSocket trả thêm `is_own` để xác nhận tin đến từ chính kết nối gửi. Ô nhập được giữ và tạm khóa trong lúc chờ xác nhận; lỗi server/mất kết nối mở khóa và giữ nội dung để thử lại. Tin từ tab khác không xóa draft hiện tại. Người gửi vẫn được xác thực bằng session, không lấy từ query string.

Cấu hình source hỗ trợ `DJANGO_DEBUG`, `DJANGO_SECRET_KEY`, `DJANGO_ALLOWED_HOSTS` (danh sách phân cách bằng dấu phẩy). Khi `DJANGO_DEBUG=False` phải cung cấp secret key. Các biến này không thay thế toàn bộ cấu hình production trong hướng dẫn triển khai.

Đăng ký: username 3–40 ký tự `[a-zA-Z0-9_-]`, email hợp lệ, mật khẩu ít nhất 8 ký tự và đạt `AUTH_PASSWORD_VALIDATORS`. Trùng username/email trả 409; đăng ký thành công trả 201 và đăng nhập ngay.
Đăng nhập: sai tài khoản/mật khẩu trả chung 401; tài khoản vô hiệu hóa với mật khẩu đúng trả 403; thiếu/sai CSRF trả JSON 403. Sau 5 lần xác thực sai cho cùng địa chỉ kết nối backend + username trong cửa sổ 5 phút, trả 429 kèm Retry-After và khóa 5 phút kể từ lần thứ 5. Thành công xóa bộ đếm; hết hạn cho thử lại. Backend dùng REMOTE_ADDR, không tin X-Forwarded-For từ client; sau proxy, nhiều người có thể chia sẻ địa chỉ, nhưng bucket vẫn tách theo username. Production cần cấu hình proxy tin cậy/rate limit bổ sung phù hợp.
Để tài khoản cũ không bị khóa ngoài ý muốn, đăng nhập vẫn nhận username/mật khẩu trước thời điểm siết quy tắc đăng ký.

[Đối chiếu các sequence và kiểm thử](docs/SEQUENCE-IMPLEMENTATION.md).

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

Chưa có tự reconnect, tải bù tin nhắn, phân trang lịch sử, giới hạn tốc độ gửi tin nhắn, reset password hay quản lý/xóa thành viên. Rate limit đăng nhập đã có.
In-memory chỉ dành cho một tiến trình development. Docker dùng Redis và PostgreSQL nhưng vẫn là cấu hình local (DEBUG=True, secrets demo, HTTP). Trước production cần cấu hình secrets, HTTPS/WSS, host/origin, backup và giám sát riêng.
