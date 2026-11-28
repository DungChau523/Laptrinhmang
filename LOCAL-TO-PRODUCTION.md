# Học và chạy chat từ local đến production

App đã bổ sung đăng ký/đăng nhập, tạo phòng và thêm thành viên bằng username. Cổng dùng là 18080 vì Windows từ chối bind cổng 8080. Sau khi cập nhật source, build lại image và chạy migrate trước khi dùng giao diện mới. Xem README để biết API và quy tắc quyền truy cập.

## 1. Hiểu các thành phần trước

| Khái niệm | Vai trò trong dự án |
| --- | --- |
| Client | React chạy trong trình duyệt của người dùng. |
| Server | Django nhận yêu cầu, kiểm tra dữ liệu, đọc/ghi database và phát tin. |
| PostgreSQL | Database lưu tin nhắn lâu dài, thay SQLite trong môi trường Docker. Django ORM vẫn là cách viết truy vấn, chưa cần tự viết SQL. |
| Redis | Chuyển sự kiện chat giữa các tiến trình Django. Không dùng làm nơi lưu lịch sử chat chính. |
| Docker image | Gói chứa ứng dụng, môi trường chạy và thư viện. Dockerfile mô tả cách tạo gói đó. |
| Container | Một phiên bản đang chạy của image. PostgreSQL, Redis, backend và web chạy riêng. |
| Docker Compose | Đọc compose.yaml để tạo mạng và chạy các container cùng nhau. |
| Volume | Vùng lưu dữ liệu độc lập với container; PostgreSQL dùng nó để giữ dữ liệu khi container bị tạo lại. Volume không thay thế backup. |
| Nginx | Nhận yêu cầu từ trình duyệt, trả file React hoặc chuyển API/WebSocket đến Django. |

Mô hình local:

```text
Trình duyệt: http://localhost:18080
                  |
           web: Nginx + React
                  |
       /api/ và /ws/ -> backend: Daphne + Django
                              |              |
                         postgres          redis
```

Chỉ cổng 18080 được mở trên 127.0.0.1 của máy bạn. Không cần cài PostgreSQL hay Redis trực tiếp lên Windows.
Trong mạng Docker, backend tìm database bằng hostname `postgres` và Redis bằng `redis`; `localhost` bên trong container chỉ chính container đó.

## 2. Chuẩn bị Docker Desktop

Máy hiện tại đã có lệnh Docker và Docker Compose. Mở Docker Desktop, đợi Engine chạy và dùng Linux containers.
Nếu chưa cài trên máy khác, làm theo https://docs.docker.com/desktop/setup/install/windows-install/ (WSL 2).

Mở PowerShell:

```powershell
cd D:\Code\project\Laptrinhmang
docker --version
docker compose version
docker info --format '{{.OSType}}'
```

Lệnh cuối phải trả `linux`. Nếu báo lỗi pipe hoặc daemon, kiểm tra Docker Desktop đã chạy.

## 3. Dựng môi trường lần đầu

Chạy từng lệnh, chờ lệnh trước thành công rồi mới chạy tiếp:

```powershell
docker compose build
docker compose up -d --wait postgres redis
docker compose run --rm backend python manage.py migrate
docker compose up -d --wait
docker compose ps
```

- `build`: tải thư viện và tạo image cho backend/frontend. Lần đầu cần Internet và có thể mất vài phút.
- `up -d`: chạy nền. `--wait` chờ dịch vụ sẵn sàng.
- `migrate`: tạo/cập nhật bảng trong PostgreSQL theo migrations của Django, không phải chuyển dữ liệu SQLite.
- `run --rm`: chạy lệnh trong container tạm rồi xóa container tạm khi hoàn tất; không xóa database.
- `ps`: xem trạng thái; postgres, redis, backend cần healthy; web cần Up.

Mở http://localhost:18080. API kiểm tra: http://localhost:18080/api/health/ phải trả `{"status":"ok"}`.
Ở chế độ này không cần chạy `npm run dev` hoặc `manage.py runserver` trên Windows.

Database PostgreSQL mới ban đầu trống. File `backend/db.sqlite3` cũ vẫn nguyên, nhưng không tự động nhập sang PostgreSQL.

## 4. Kiểm thử chức năng

1. Mở http://localhost:18080 trong cửa sổ thường và cửa sổ ẩn danh (hai phiên cookie khác nhau).
2. Đăng ký hai tài khoản `alice` và `binh`, mỗi cửa sổ một tài khoản, dùng hai email khác nhau.
3. Với `alice`, tạo phòng, rồi thêm username `binh`. Với `binh`, đợi tối đa khoảng 5 giây để phòng xuất hiện, bấm vào và chat.
4. Tài khoản chưa được thêm không được thấy phòng hoặc đọc lịch sử. Chỉ chủ phòng được thêm người dùng; username phải đăng ký trước.
5. Refresh và vào lại phòng: lịch sử phải còn.
6. Chạy lệnh bên dưới, refresh và vào lại phòng: lịch sử vẫn phải còn.

```powershell
docker compose restart backend
```

App tự động kết nối lại bằng cơ chế exponential backoff (kèm nút "Kết nối lại" thủ công) và tự tải bù lịch sử tin nhắn sau khi backend khởi động lại.

Kiểm tra lưu trữ qua lần dừng toàn bộ:

```powershell
docker compose down
docker compose up -d --wait
```

Mở lại phòng, tin nhắn vẫn còn vì volume PostgreSQL được giữ. Không thêm `-v` vào lệnh down: tùy chọn đó xóa volume chứa database.

## 5. Kiểm thử tự động và xem dữ liệu

Kiểm tra toàn tuyến qua Nginx bằng hai WebSocket thật từ PowerShell:

```powershell
.\scripts\Test-Local.ps1
```

Kỳ vọng `PASS`. Script tạo hai tài khoản và một phòng thử, thêm thành viên rồi kiểm tra tin xuất hiện trong API lịch sử. Dữ liệu thử được giữ, hai phiên được đăng xuất khi xong.

```powershell
docker compose exec backend python manage.py check
docker compose exec backend python manage.py test chat
docker compose exec redis redis-cli ping
docker compose exec postgres psql -U chat -d chat -c 'SELECT id, room, username, content FROM chat_message ORDER BY id DESC LIMIT 10;'
```

Kỳ vọng: Django không báo lỗi, 34 tests backend đạt, Redis trả PONG, câu SELECT hiển thị tin đã gửi. Frontend có thêm 14 tests chạy bằng `npm test` tại thư mục frontend.
Tests dùng database tạm `test_chat`, không xóa tin trong database `chat`. Chạy bộ tests khi bạn không đang demo, vì tests dùng chung Redis local.
Tài khoản database local có quyền tạo database để Django chạy tests; production cần tài khoản với quyền hạn phù hợp hơn.

Health endpoint hiện chỉ kiểm tra Django trả lời HTTP; không thay thế bài kiểm tra database và WebSocket.

## 6. Làm việc hằng ngày

| Việc cần làm | Lệnh |
| --- | --- |
| Khởi động lại môi trường đã dựng | `docker compose up -d --wait` |
| Xem trạng thái | `docker compose ps` |
| Xem lỗi | `docker compose logs --tail=100 backend web` |
| Theo dõi log trực tiếp | `docker compose logs -f backend web` (Ctrl+C chỉ dừng xem log) |
| Dừng tạm | `docker compose stop` |
| Gỡ container/mạng, giữ database | `docker compose down` |
| Áp dụng sửa code | `docker compose up -d --build --wait` |
| Áp dụng migration mới | `docker compose exec backend python manage.py migrate` |

Code được COPY vào image, nên sửa file trên Windows chưa làm container thay đổi ngay: cần build lại.
Nếu muốn phát triển với hot reload, vẫn có thể dùng quy trình venv + Vite cũ trong README (SQLite và in-memory riêng).

## 7. Tập backup trước khi production

Tạo bản backup trong container rồi chép ra Windows (tránh redirect file nhị phân bằng PowerShell):

```powershell
New-Item -ItemType Directory -Force backups
docker compose exec postgres pg_dump -U chat -d chat -Fc -f /tmp/chat.dump
docker compose cp postgres:/tmp/chat.dump ./backups/chat.dump
```

Thử khôi phục vào database mới, không ghi đè database đang dùng. Lần đầu:

```powershell
docker compose exec postgres createdb -U chat chat_restore_check
docker compose exec postgres pg_restore -U chat -d chat_restore_check --no-owner /tmp/chat.dump
docker compose exec postgres psql -U chat -d chat_restore_check -c 'SELECT COUNT(*) FROM chat_message;'
```

Nếu thử lần nữa, dùng tên database kiểm tra khác. Khi Docker bị tạo lại, `/tmp/chat.dump` không còn; dùng `docker compose cp ./backups/chat.dump postgres:/tmp/chat.dump` để đưa bản backup vào lại.
Trên production cần lịch backup, bản sao ngoài VPS và kiểm tra restore định kỳ. Database thử nằm cùng volume nên không phải bản backup ngoài máy.

## 8. Các lỗi thường gặp

| Hiện tượng | Cách xử lý |
| --- | --- |
| Cannot connect / pipe not found | Mở Docker Desktop, đợi Engine chạy, chạy lại docker info. |
| Cổng 18080 đang dùng | Đổi `127.0.0.1:18080:80` trong compose.yaml thành `127.0.0.1:18081:80`, chạy up lại rồi mở localhost:18081. |
| relation chat_message does not exist | Chạy migrate ở bước 3. |
| Lỗi database password sau khi đổi Compose | Biến POSTGRES_PASSWORD chỉ đặt mật khẩu lúc tạo database lần đầu. Đổi trong file không đổi mật khẩu của volume đã có. Không xóa volume để sửa nếu còn dữ liệu cần giữ. |
| 502 Bad Gateway | Xem logs backend/web, kiểm tra backend healthy. Sau khi tạo lại backend có thể đợi khoảng 10 giây để Nginx cập nhật DNS. |
| WebSocket mất kết nối | Client tự động kết nối lại (exponential backoff) và đồng bộ lịch sử; nếu quá số lần thử tối đa, bấm nút "Kết nối lại" hoặc xem logs backend. |
| Dữ liệu khác bản chạy venv | Hai môi trường dùng hai database độc lập: PostgreSQL trong Docker và SQLite trên Windows. |

## 9. Khi nào chuyển sang production?

Chỉ chuyển sau khi chat hai tab, phân tách phòng, giữ lịch sử qua restart, tests và backup/restore đều đạt.
Đây mới là môi trường tập deploy local: DEBUG=True, secrets/mật khẩu database demo và HTTP. Đã có đăng nhập và phòng giới hạn thành viên, nhưng không dùng nguyên compose.yaml này để mở public.

Lộ trình tiếp theo theo thứ tự:

1. Kiểm thử đăng nhập, tạo phòng, thêm thành viên, quyền đọc lịch sử và gửi tin đã có. Hoàn thiện quản lý thành viên nếu cần.
2. Thêm reconnect, tải bù tin sau mất mạng, chống gửi trùng, giới hạn tốc độ gửi.
3. Tạo settings production và Compose riêng: secrets ngoài Git, DEBUG=False, tên miền trong ALLOWED_HOSTS/CSRF/origin, database user phù hợp, restart policy, log và healthcheck.
4. Chọn VPS Linux và tên miền. Cài Docker Engine + Compose theo hướng dẫn chính thức cho bản Linux đó. Chỉ mở SSH/HTTP/HTTPS; không mở PostgreSQL hoặc Redis ra Internet.
5. Đưa mã nguồn lên VPS, đặt secrets, build image đã kiểm thử, chạy PostgreSQL/Redis và migrate. Nếu cần dữ liệu cũ thì backup/restore có kế hoạch trước.
6. Trỏ DNS về VPS, cấu hình HTTPS và WSS, reverse proxy, static/admin nếu dùng. Chạy `python manage.py check --deploy` với settings production.
7. Kiểm thử bằng hai thiết bị ngoài mạng local, kiểm tra restart, backup/restore, log và quy trình quay lại phiên bản trước.
8. Sau khi các kiểm tra đạt mới cho người dùng thật truy cập.

Chưa cần thuê VPS để hoàn thành bước 1–7 của phần local. File production và lệnh gắn domain sẽ được hoàn thiện sau khi chọn máy chủ/tên miền; hiện chưa deploy ra Internet.

## Tài liệu gốc

- Docker Desktop: https://docs.docker.com/desktop/setup/install/windows-install/
- Compose và thứ tự khởi động: https://docs.docker.com/compose/how-tos/startup-order/
- PostgreSQL image và volume: https://hub.docker.com/_/postgres
- Django PostgreSQL: https://docs.djangoproject.com/en/5.2/ref/databases/
- Redis channel layer: https://channels.readthedocs.io/en/latest/topics/channel_layers.html
- Nginx WebSocket: https://nginx.org/en/docs/http/websocket.html
- Django production: https://docs.djangoproject.com/en/5.2/howto/deployment/checklist/
