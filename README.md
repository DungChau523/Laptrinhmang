# Realtime Chat — Django + React

Dự án khởi tạo gồm Django 5.2, Django REST Framework, Channels/Daphne và React với Vite.
Tin nhắn được lưu bằng SQLite; WebSocket phát tin tới các client trong cùng phòng.

## Chạy trên Windows (PowerShell)

Mở hai terminal tại thư mục gốc dự án.

Terminal 1 — backend:

```powershell
.\venv\Scripts\python.exe backend\manage.py migrate
.\venv\Scripts\python.exe backend\manage.py runserver 127.0.0.1:8000
```

Terminal 2 — frontend:

```powershell
cd frontend
npm run dev
```

Mở http://127.0.0.1:5173 trong hai tab, nhập hai tên khác nhau, cùng phòng `general`, rồi gửi tin.
Frontend chuyển tiếp `/api` và `/ws` tới backend qua Vite proxy; không cần cấu hình CORS cho cách chạy này.
Ctrl+C trong từng terminal để dừng server.

## Cài lại trên máy mới

Dùng Python 3.14 và Node.js 24 LTS (môi trường đã kiểm tra).

```powershell
py -3.14 -m venv venv
.\venv\Scripts\python.exe -m pip install -r backend\requirements.txt
.\venv\Scripts\python.exe backend\manage.py migrate
cd frontend
npm ci
```

Trên máy hiện tại, dùng trực tiếp Python trong `venv` vì lệnh `python` toàn cục đang trỏ vào Windows Store alias.
Các phiên bản được lưu trong `backend/requirements.txt` và `frontend/package-lock.json`.

## Cấu trúc

- `backend/config/`: settings, URL, ASGI.
- `backend/chat/`: model, serializer, API, WebSocket consumer, tests và migrations.
- `frontend/src/`: giao diện React.
- `frontend/vite.config.js`: proxy API/WebSocket khi phát triển.

## Endpoint

- `GET /api/health/`: kiểm tra backend.
- `GET /api/rooms/general/messages/`: 100 tin gần nhất, theo thứ tự cũ đến mới.
- `ws://127.0.0.1:8000/ws/chat/general/?username=Minh`: kết nối chat (`username` gắn theo phiên kết nối).

Payload gửi qua WebSocket:

```json
{"content": "Xin chào!"}
```

Server trả `id`, `room`, `username`, `content`, `created_at`, `is_own` hoặc một object có `error`.
Tên phòng: 1–50 ký tự chữ ASCII, số, gạch ngang/gạch dưới. Tên hiển thị tối đa 40 ký tự; tin nhắn tối đa 2000 ký tự.

## Kiểm tra

```powershell
.\venv\Scripts\python.exe backend\manage.py check
.\venv\Scripts\python.exe backend\manage.py test chat
cd frontend
npm run build
npm run lint
```

## Phạm vi bản cơ bản

Kết quả setup: Django check và 3 bài kiểm thử đã qua; frontend build thành công. Trên máy hiện tại, Windows Application Control chặn native binding của Oxlint nên `npm run lint` chưa chạy được; đây không phải kết quả lint đạt.

Đây là cấu hình development: phòng công khai, tên hiển thị tự nhập, chưa có đăng nhập/xác thực, phân quyền hoặc giới hạn tốc độ gửi.
SQLite lưu lịch sử qua các lần khởi động. Channel layer dùng bộ nhớ trong và chỉ hỗ trợ một tiến trình server.
Trước khi triển khai thật cần thêm xác thực, Redis channel layer, database phù hợp, secret key từ biến môi trường, DEBUG=False, HTTPS/WSS và cấu hình host/origin.
`npm run build` tạo frontend tĩnh; Vite proxy chỉ áp dụng cho development, cần reverse proxy tương ứng khi deploy.

Tài liệu: [Django Channels](https://channels.readthedocs.io/en/stable/installation.html), [Vite](https://vite.dev/guide/).
