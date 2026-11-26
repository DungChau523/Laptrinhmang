# Sequence Diagrams — Realtime Chat (Django + React)

Tài liệu tổng hợp và cập nhật toàn bộ 6 sequence diagram của hệ thống (đồng bộ từ bộ sơ đồ `.drawio` gốc), phản ánh:
- **Mã hóa tin nhắn khi lưu trữ (Encryption-at-Rest — AES-256-GCM)** theo thiết kế trong [README.md](../README.md) (`backend/chat/crypto.py`, khóa 256-bit `CHAT_ENCRYPTION_KEY`, nonce 12B ngẫu nhiên, `AAD = room`, định dạng `enc:v1:...`, tương thích plaintext cũ và fallback `"[Không thể giải mã tin nhắn]"` khi `InvalidTag`).
- **Xác thực danh tính phiên WebSocket & chống lỗi runtime** theo code mới nhất ([consumers.py](../backend/chat/consumers.py), [App.jsx](../frontend/src/App.jsx), [settings.py](../backend/config/settings.py)): gắn `?username=` khi handshake (từ chối `4001` nếu không hợp lệ), chặn giả mạo `username`, cờ `is_own` theo `channel_name`, giữ nguyên draft khi gửi lỗi (`sending`), `JSON.parse` an toàn và guard `disconnect()`.
- **Băm mật khẩu PBKDF2-SHA256** trong luồng Đăng ký / Đăng nhập (phạm vi mở rộng xác thực tài khoản).

---

## 1. Sơ đồ Tổng quan Toàn hệ thống

```mermaid
sequenceDiagram
    autonumber
    actor UserA as Người dùng A
    participant UI_A as React App (Tab A)
    participant Proxy as Vite Proxy (:5173)
    participant Auth as Auth & REST API<br/>(Django Views)
    participant ASGI as ASGI & Consumer<br/>(Django Channels)
    participant Crypto as Crypto Service<br/>(AES-256-GCM)
    participant Layer as Channel Layer<br/>(InMemory)
    participant DB as SQLite DB<br/>(auth_user & chat_message)
    participant UI_B as React App (Tab B)

    Note over UserA, DB: 1. ĐĂNG KÝ & ĐĂNG NHẬP TÀI KHOẢN (Mở rộng xác thực)
    UserA->>UI_A: Nhập form Đăng ký (username, email, password, confirmPassword)
    UI_A->>UI_A: Kiểm tra không rỗng, định dạng email, password >= 8 ký tự, khớp confirmPassword
    UI_A->>Proxy: POST /api/auth/register/
    Proxy->>Auth: Kiểm tra trùng tài khoản & AUTH_PASSWORD_VALIDATORS
    Auth->>DB: Lưu user mới (PBKDF2-SHA256 hash) vào auth_user
    DB-->>UI_A: 201 Created

    UserA->>UI_A: Nhập form Đăng nhập (username, password)
    UI_A->>UI_A: Kiểm tra không bỏ trống / thiếu trường
    UI_A->>Proxy: POST /api/auth/login/
    Proxy->>Auth: authenticate() & login() (kiểm tra PBKDF2-SHA256)
    Auth->>DB: Kiểm tra mật khẩu & tạo phiên trong django_session
    DB-->>UI_A: 200 OK (Session / Cookie)

    Note over UserA, UI_B: 2. VÀO PHÒNG, BẮT TAY WEBSOCKET & TẢI LỊCH SỬ (GIẢI MÃ AES-256-GCM)
    UserA->>UI_A: Nhập tên hiển thị (1..40), chọn phòng (1..50 [a-zA-Z0-9_-]) & bấm "Vào phòng"
    UI_A->>Proxy: Mở WebSocket ws://.../ws/chat/{room}/?username={encoded}
    Proxy->>ASGI: AllowedHostsOriginValidator -> ChatConsumer.connect() (validate username 1..40)
    ASGI->>Layer: group_add("chat.{room}", channel_name)
    ASGI-->>UI_A: 101 Switching Protocols (ws.onopen -> "Đã kết nối")
    UI_A->>Proxy: GET /api/rooms/{room}/messages/
    Proxy->>Auth: history(request, room)
    Auth->>DB: Lấy 100 tin nhắn mới nhất (enc:v1:... hoặc plaintext cũ), đảo ngược cũ -> mới
    DB-->>Auth: Danh sách bản ghi Message
    Auth->>Crypto: decrypt_content(content, aad=room) cho từng tin (MessageSerializer.to_representation)
    Crypto-->>Auth: Plaintext (hoặc "[Không thể giải mã tin nhắn]" nếu InvalidTag)
    Auth-->>UI_A: 200 OK (Gộp Map theo id, chống trùng lặp & cuộn xuống cuối)

    Note over UserA, UI_B: 3. GỬI, MÃ HÓA AES-256-GCM, LƯU DB & BROADCAST REALTIME
    UserA->>UI_A: Nhập tin nhắn (1..2000 ký tự) & bấm Gửi
    UI_A->>UI_A: Kiểm tra content.trim(), !sending, readyState === OPEN -> setSending(true), giữ draft
    UI_A->>Proxy: ws.send(JSON.stringify({content}))
    Proxy->>ASGI: receive() (<= 16000 ký tự, JSON hợp lệ) -> ép username = self.username
    ASGI->>ASGI: MessageSerializer.is_valid() (kiểm tra plaintext <= 2000 ký tự)
    ASGI->>Crypto: encrypt_content(content, aad=room) (nonce 12B + AES-256-GCM + tag 16B)
    Crypto-->>ASGI: Chuỗi "enc:v1:<base64url(nonce + ciphertext + tag)>"
    ASGI->>DB: INSERT INTO chat_message (room, username, content=enc:v1:..., created_at)
    DB-->>ASGI: Bản ghi Message mới (id, created_at)
    ASGI->>Crypto: decrypt_content(stored, aad=room) khi serialize trả về
    Crypto-->>ASGI: Plaintext
    ASGI->>Layer: group_send("chat.{room}", {type: "chat.message", message: data, sender: channel_name})
    par Phát về Tab A (Người gửi)
        Layer-->>UI_A: send_json({...message, is_own: true}) -> JSON.parse an toàn, xóa draft, setSending(false), "message own"
    and Phát sang Tab B (Cùng phòng)
        Layer-->>UI_B: send_json({...message, is_own: false}) -> JSON.parse an toàn, hiển thị "message"
    end

    Note over UserA, DB: 4. RỜI PHÒNG & ĐĂNG XUẤT
    UserA->>UI_A: Bấm "Rời phòng" / "Đăng xuất"
    UI_A->>UI_A: active = false, setSending(false), controller.abort(), ws.close()
    UI_A->>ASGI: WebSocket Close -> disconnect() (guard hasattr(self, "group"))
    ASGI->>Layer: group_discard("chat.{room}", channel_name)
    UI_A->>Auth: POST /api/auth/logout/ -> Xóa session
```

---

## 2. Sơ đồ Đăng ký Tài khoản (`User Registration`)

```mermaid
sequenceDiagram
    autonumber
    actor User as Người dùng
    participant UI as React UI<br/>(Form Đăng ký)
    participant Proxy as Vite Proxy<br/>(:5173 -> :8000)
    participant API as Auth Register API<br/>(Django View/Serializer)
    participant PwdVal as Password Validators<br/>(config/settings.py)
    participant DB as SQLite Database<br/>(auth_user)

    User->>UI: Nhập username, email, password, confirmPassword
    UI->>UI: Kiểm tra trạng thái ô nhập realtime (disable nút nếu rỗng)
    User->>UI: Nhấn nút "Đăng ký" (onSubmit)
    UI->>UI: Thực hiện Client-side Validation

    alt TH1.1: Không nhập / bỏ trống tất cả hoặc nhập thiếu bất kỳ trường nào (chỉ có khoảng trắng)
        UI-->>User: Chặn submit, báo lỗi "Vui lòng điền đầy đủ thông tin bắt buộc" & focus ô trống
    else TH1.2: Username chưa đủ ký tự (< 3), quá dài (> 40) hoặc chứa ký tự đặc biệt/khoảng trắng
        UI-->>User: Chặn submit, báo lỗi "Tên đăng nhập phải từ 3-40 ký tự (chữ không dấu, số, _, -)"
    else TH1.3: Email sai định dạng (không khớp chuẩn email)
        UI-->>User: Chặn submit, báo lỗi "Địa chỉ email không hợp lệ"
    else TH1.4: Mật khẩu chưa đủ ký tự (< 8 ký tự)
        UI-->>User: Chặn submit, báo lỗi "Mật khẩu phải có ít nhất 8 ký tự"
    else TH1.5: Mật khẩu xác nhận không khớp (password !== confirmPassword)
        UI-->>User: Chặn submit, báo lỗi "Mật khẩu xác nhận không khớp"
    else Dữ liệu tại Client hợp lệ
        UI->>UI: setLoading(true), setError("")
        UI->>Proxy: POST /api/auth/register/ {username, email, password, confirmPassword}

        alt TH1.8: Lỗi mạng hoặc Backend cổng 8000 chưa chạy
            Proxy--xUI: Network Error / 502 Bad Gateway
            UI->>UI: setLoading(false), setError("Không thể kết nối máy chủ. Kiểm tra backend tại cổng 8000.")
            UI-->>User: Hiển thị thông báo lỗi kết nối
        else Kết nối tới Backend thành công
            Proxy->>API: Chuyển tiếp HTTP POST /api/auth/register/
            API->>API: Kiểm tra cú pháp JSON, trường bắt buộc & độ dài

            alt Dữ liệu gửi lên bị thiếu hoặc sai định dạng (Bypass Client)
                API-->>UI: 400 Bad Request {"error": "Dữ liệu đầu vào không hợp lệ"}
                UI-->>User: Hiển thị lỗi chi tiết từng trường
            else Định dạng cơ bản hợp lệ -> Kiểm tra trùng lặp trong DB
                API->>DB: SELECT 1 FROM auth_user WHERE username = ? OR email = ?

                alt TH1.7: Username hoặc Email đã tồn tại trong hệ thống
                    DB-->>API: Đã tồn tại bản ghi
                    API-->>UI: 409 Conflict {"error": "Tên đăng nhập hoặc email đã được sử dụng"}
                    UI->>UI: setLoading(false), setError(error)
                    UI-->>User: Báo lỗi trùng tài khoản / email
                else Chưa tồn tại -> Kiểm tra độ mạnh mật khẩu (AUTH_PASSWORD_VALIDATORS)
                    DB-->>API: Chưa tồn tại
                    API->>PwdVal: validate_password(password, user)
                    Note over API, PwdVal: 1. UserAttributeSimilarityValidator (giống username/email)<br/>2. MinimumLengthValidator (< 8 ký tự)<br/>3. CommonPasswordValidator (mật khẩu phổ biến: 12345678...)<br/>4. NumericPasswordValidator (toàn chữ số)

                    alt TH1.6: Vi phạm bất kỳ quy tắc mật khẩu nào của Django
                        PwdVal-->>API: ValidationError (Danh sách lý do mật khẩu yếu)
                        API-->>UI: 400 Bad Request {"error": ["Mật khẩu quá phổ biến / chỉ chứa số / giống tên đăng nhập"]}
                        UI->>UI: setLoading(false), setError(error)
                        UI-->>User: Hiển thị yêu cầu đặt lại mật khẩu mạnh hơn
                    else TH1.9: Mật khẩu đạt chuẩn (Happy Path)
                        PwdVal-->>API: Hợp lệ (OK)
                        API->>API: make_password(password) (Băm mật khẩu bằng PBKDF2_SHA256)
                        API->>DB: INSERT INTO auth_user (username, email, password_hash, is_active=1, date_joined)
                        DB-->>API: User instance (id, username, email)
                        API-->>UI: 201 Created {"id": ..., "username": ..., "message": "Đăng ký thành công"}
                        UI->>UI: setLoading(false), chuyển sang màn hình Đăng nhập / Phòng chat
                        UI-->>User: Thông báo "Đăng ký tài khoản thành công!"
                    end
                end
            end
        end
    end
```

---

## 3. Sơ đồ Đăng nhập (`User Login`)

```mermaid
sequenceDiagram
    autonumber
    actor User as Người dùng
    participant UI as React UI<br/>(Form Đăng nhập)
    participant Proxy as Vite Proxy<br/>(:5173 -> :8000)
    participant CSRF as CsrfViewMiddleware &<br/>RateLimiter
    participant Auth as Django Auth View<br/>(authenticate / login)
    participant DB as SQLite Database<br/>(auth_user & django_session)

    User->>UI: Nhập username và password trên màn hình Đăng nhập

    alt TH2.1: Cả 2 ô đều trống hoặc chỉ chứa khoảng trắng ("   ")
        UI->>UI: Vô hiệu hóa nút "Đăng nhập" (disabled = true)
        User->>UI: Nhấn Enter
        UI-->>User: Chặn submit, báo lỗi "Vui lòng nhập tên đăng nhập và mật khẩu"
    else TH2.2: Nhập thiếu 1 trong 2 trường (chỉ nhập username hoặc chỉ nhập password)
        UI->>UI: Giữ nút "Đăng nhập" ở trạng thái disabled / chặn tại hàm onSubmit
        UI-->>User: Báo lỗi "Không được để trống tên đăng nhập / mật khẩu" & focus vào ô còn thiếu
    else TH2.3: Username chưa đủ ký tự (< 3) hoặc quá dài (> 40) hoặc password < 8 ký tự
        UI-->>User: Chặn submit, báo lỗi "Độ dài thông tin đăng nhập không hợp lệ"
    else Đã nhập đủ cả 2 trường hợp lệ
        User->>UI: Nhấn nút "Đăng nhập"
        UI->>UI: setLoading(true), setError("")
        UI->>Proxy: POST /api/auth/login/ {username: username.trim(), password} (+ CSRF Header)

        alt TH2.4: Không kết nối được Backend (Server cổng 8000 dừng hoặc đứt mạng)
            Proxy--xUI: Connection Refused / Network Error
            UI->>UI: setLoading(false), setError("Không thể kết nối máy chủ xác thực tại cổng 8000.")
            UI-->>User: Hiển thị cảnh báo lỗi kết nối
        else Kết nối tới Backend thành công
            Proxy->>CSRF: Chuyển tiếp HTTP POST /api/auth/login/

            alt TH2.5: Thiếu hoặc sai CSRF Token
                CSRF-->>UI: 403 Forbidden {"error": "CSRF verification failed"}
                UI-->>User: Báo lỗi phiên làm việc không hợp lệ, yêu cầu tải lại trang
            else TH2.6: Đăng nhập sai quá nhiều lần liên tiếp (Brute-force Rate Limit)
                CSRF-->>UI: 429 Too Many Requests {"error": "Thử sai quá nhiều lần, vui lòng đợi 5 phút"}
                UI-->>User: Khóa tạm thời nút Đăng nhập & hiển thị cảnh báo
            else CSRF hợp lệ & Trong giới hạn cho phép
                CSRF->>Auth: Chuyển request tới view login
                Auth->>DB: SELECT * FROM auth_user WHERE username = ?

                alt TH2.7: Tài khoản không tồn tại (Nhập sai username)
                    DB-->>Auth: Không tìm thấy bản ghi (None)
                    Auth-->>UI: 401 Unauthorized {"error": "Tên đăng nhập hoặc mật khẩu không chính xác"}
                    UI->>UI: setLoading(false), setError(error)
                    UI-->>User: Hiển thị lỗi (không tiết lộ rõ sai username hay password để bảo mật)
                else Tìm thấy tài khoản trong DB
                    DB-->>Auth: Bản ghi User (password_hash, is_active)
                    Auth->>Auth: check_password(raw_password, user.password_hash) (so khớp PBKDF2_SHA256)

                    alt TH2.8: Sai mật khẩu (check_password == False)
                        Auth-->>UI: 401 Unauthorized {"error": "Tên đăng nhập hoặc mật khẩu không chính xác"}
                        UI->>UI: setLoading(false), setError(error)
                        UI-->>User: Hiển thị lỗi "Tên đăng nhập hoặc mật khẩu không chính xác"
                    else Mật khẩu đúng -> Kiểm tra trạng thái hoạt động của tài khoản
                        alt TH2.9: Tài khoản bị khóa hoặc chưa kích hoạt (user.is_active == False)
                            Auth-->>UI: 403 Forbidden {"error": "Tài khoản của bạn đã bị khóa hoặc vô hiệu hóa"}
                            UI->>UI: setLoading(false), setError(error)
                            UI-->>User: Hiển thị thông báo tài khoản bị khóa
                        else TH2.10: Đăng nhập thành công (Happy Path)
                            Auth->>DB: Tạo phiên trong bảng django_session (login(request, user))
                            DB-->>Auth: session_key
                            Auth-->>UI: 200 OK {"username": user.username} + Set-Cookie: sessionid=...
                            UI->>UI: Lưu thông tin người dùng, setError(""), chuyển sang màn hình Chọn Phòng Chat
                            UI-->>User: Hiển thị giao diện Chọn phòng với tên người dùng đã xác thực
                        end
                    end
                end
            end
        end
    end
```

---

## 4. Sơ đồ Vào phòng Chat, Bắt tay WebSocket & Tải lịch sử (`join`, `connect`, `history` & Giải mã AES-256-GCM)

```mermaid
sequenceDiagram
    autonumber
    actor User as Người dùng
    participant App as React App<br/>(frontend/src/App.jsx)
    participant Vite as Vite Proxy<br/>(vite.config.js)
    participant ASGI as ASGI & OriginValidator<br/>(config/asgi.py)
    participant Consumer as ChatConsumer<br/>(chat/consumers.py)
    participant Layer as InMemoryChannelLayer
    participant View as views.history & Serializer<br/>(chat/views.py)
    participant Crypto as crypto.decrypt_content<br/>(AES-256-GCM)
    participant DB as SQLite DB<br/>(chat_message)

    User->>App: Nhập "Tên hiển thị" (username) & "Phòng chat" (room), bấm "Vào phòng"
    App->>App: Gọi hàm join(event) -> event.preventDefault()

    alt TH3.1: Không nhập Tên hiển thị hoặc chỉ nhập toàn khoảng trắng (!username.trim())
        App-->>User: Dừng xử lý (return), HTML5/UI yêu cầu nhập Tên hiển thị
    else TH3.2: Tên hiển thị vượt quá 40 ký tự
        App-->>User: Input maxLength={40} tự động chặn không cho nhập quá 40 ký tự
    else TH3.3: Không nhập Phòng chat hoặc sai định dạng (!/^[a-zA-Z0-9_-]{1,50}$/.test(room))
        Note over User, App: Sai khi: rỗng, có dấu tiếng Việt, có khoảng trắng,<br/>ký tự đặc biệt (@, #, $...) hoặc dài > 50 ký tự
        App-->>User: Dừng xử lý (return), nhắc lỗi định dạng tên phòng
    else Tên hiển thị & Tên phòng hợp lệ
        App->>App: setError(""), setMessages([]), setSending(false), setStatus("Đang kết nối...")
        App->>App: setSession({ username: username.trim(), room })
        App->>App: useEffect([session]) khởi tạo AbortController & mở WebSocket
        App->>Vite: Kết nối ws://127.0.0.1:5173/ws/chat/{room}/?username={encodeURIComponent(username)}
        Vite->>ASGI: Proxy Upgrade ws://127.0.0.1:8000/ws/chat/{room}/?username=...
        ASGI->>ASGI: AllowedHostsOriginValidator kiểm tra Origin với ALLOWED_HOSTS

        alt TH3.4: Origin không hợp lệ (ngoài ALLOWED_HOSTS) hoặc URL sai regex
            ASGI--xApp: Từ chối kết nối WebSocket (403 / Close)
            App->>App: ws.onerror -> setSending(false), setError("Không thể kết nối. Kiểm tra backend tại cổng 8000.")
            App->>App: ws.onclose -> setSending(false), setStatus("Mất kết nối — hãy rời phòng và vào lại")
            App-->>User: Hiển thị cảnh báo lỗi & khóa nút "Gửi"
        else TH3.5: Backend tại cổng 8000 đang tắt / không phản hồi
            Vite--xApp: WebSocket Error
            App->>App: ws.onerror -> setSending(false), setError("Không thể kết nối. Kiểm tra backend tại cổng 8000.")
            App->>App: ws.onclose -> setSending(false), setStatus("Mất kết nối — hãy rời phòng và vào lại")
            App-->>User: Hiển thị lỗi kết nối trên giao diện
        else Origin & URL hợp lệ -> Gọi ChatConsumer.connect()
            ASGI->>Consumer: connect() -> parse_qs(query_string) lấy username.strip()

            alt TH3.5b: Thiếu username, chỉ chứa khoảng trắng hoặc > 40 ký tự (Bypass UI)
                Consumer-->>App: self.close(code=4001) & return (chưa gán self.group, chưa accept)
                Consumer->>Consumer: disconnect(4001) -> bỏ qua group_discard nhờ guard hasattr(self, "group")
                App->>App: ws.onclose -> setSending(false), setStatus("Mất kết nối — hãy rời phòng và vào lại")
            else username hợp lệ (1..40 ký tự) -> Chấp nhận kết nối WebSocket
                Consumer->>Consumer: self.username = username, self.room = kwargs["room"], self.group = f"chat.{self.room}"
                Consumer->>Layer: async_to_sync(group_add)("chat.{room}", self.channel_name)
                Layer-->>Consumer: OK
                Consumer-->>App: self.accept() (101 Switching Protocols)
                App->>App: ws.onopen -> setStatus("Đã kết nối")

                Note over App, DB: TẢI 100 TIN NHẮN LỊCH SỬ GẦN NHẤT & GIẢI MÃ AES-256-GCM
                App->>Vite: fetch("/api/rooms/{room}/messages/", { signal: controller.signal })
                Vite->>ASGI: HTTP GET /api/rooms/{room}/messages/
                ASGI->>View: history(request, room)

                alt TH3.6: Người dùng bấm "Rời phòng" ngay khi đang tải lịch sử dở dang
                    App->>App: controller.abort() hủy request fetch
                    App->>App: catch (e) -> e.name === "AbortError" -> Bỏ qua, không báo lỗi giả
                else TH3.7: Lỗi máy chủ khi tải lịch sử (!response.ok, VD: HTTP 500/404)
                    View-->>App: HTTP 500 / 404 Error
                    App->>App: throw new Error("Không tải được lịch sử tin nhắn.")
                    App->>App: setError("Không tải được lịch sử tin nhắn.")
                    App-->>User: Hiển thị cảnh báo lỗi nhưng vẫn giữ kết nối phòng chat
                else Truy vấn CSDL thành công (HTTP 200 OK)
                    View->>DB: Message.objects.filter(room=room).order_by('-id')[:100]
                    DB-->>View: Danh sách tối đa 100 bản ghi mới nhất (content dạng enc:v1:... hoặc plaintext cũ)
                    View->>View: Đảo ngược messages[::-1] (cũ -> mới) & chạy MessageSerializer.to_representation()

                    loop Với từng tin nhắn trong danh sách lịch sử
                        View->>Crypto: decrypt_content(msg.content, room=msg.room)
                        alt Bản ghi có tiền tố "enc:v1:" và giải mã AES-256-GCM (nonce 12B, AAD=room) thành công
                            Crypto-->>View: Nội dung plaintext gốc
                        else Bản ghi cũ không có tiền tố "enc:v1:" (Legacy Plaintext)
                            Crypto-->>View: Giữ nguyên plaintext gốc (tương thích ngược)
                        else Bản mã bị sửa đổi / sai khóa / sai phòng AAD (InvalidTag hoặc lỗi Base64)
                            Crypto->>Crypto: Ghi log cảnh báo lỗi giải mã
                            Crypto-->>View: Trả chuỗi thay thế "[Không thể giải mã tin nhắn]" (không làm sập API)
                        end
                    end

                    View-->>App: 200 OK (JSON Array các tin nhắn đã giải mã)

                    alt TH3.8: Phòng mới chưa có tin nhắn nào (history == [])
                        App->>App: messages = []
                        App-->>User: Hiển thị dòng gợi ý "Chưa có tin nhắn. Hãy gửi lời chào!"
                    else TH3.9: Phòng đã có tin nhắn (kể cả khi có tin realtime vừa tới trong lúc fetch)
                        App->>App: Gộp [...history, ...current] qua new Map(m => [m.id, m]) để khử trùng lặp & giữ is_own
                        App->>App: Sắp xếp tăng dần theo id: sort((a, b) => a.id - b.id)
                        App->>App: useEffect([messages]) -> bottom.scrollIntoView({ behavior: "smooth" })
                        App-->>User: Hiển thị danh sách tin nhắn (fallback so tên cho tin lịch sử) & cuộn xuống cuối
                    end
                end
            end
        end
    end
```

---

## 5. Sơ đồ Soạn thảo, Mã hóa AES-256-GCM, Gửi & Phát tán Tin nhắn Realtime

```mermaid
sequenceDiagram
    autonumber
    actor Sender as Người dùng A<br/>(Người gửi)
    participant Tab1 as React Tab 1<br/>(Phòng general)
    participant Consumer1 as ChatConsumer #1<br/>(Phòng general)
    participant Serializer as MessageSerializer<br/>(chat/serializers.py)
    participant Crypto as crypto.py<br/>(AES-256-GCM)
    participant DB as SQLite DB<br/>(chat_message)
    participant Layer as InMemoryChannelLayer
    participant Consumer2 as ChatConsumer #2<br/>(Cùng phòng general)
    participant Tab2 as React Tab 2<br/>(Cùng phòng general)
    participant ConsumerOther as ChatConsumer #3<br/>(Phòng other)

    Note over Sender, Tab1: KIỂM TRA RÀNG BUỘC TRÊN Ô NHẬP TIN NHẮN (FRONTEND)
    Sender->>Tab1: Tương tác với ô nhập tin nhắn (placeholder="Nhập tin nhắn...")

    alt TH4.1: Ô chat trống ("") hoặc toàn khoảng trắng ("   ")
        Tab1->>Tab1: Khóa nút "Gửi": disabled={!content.trim()}
        Sender->>Tab1: Nhấn Enter (onSubmit={send})
        Tab1->>Tab1: if (!text) return -> Chặn đứng, KHÔNG gửi qua WebSocket
        Tab1-->>Sender: Giữ nguyên màn hình, không phát sinh gói tin rỗng
    else TH4.2: WebSocket chưa kết nối / đứt kết nối hoặc đang chờ gửi (sending === true)
        Tab1->>Tab1: Khóa nút "Gửi": disabled={status !== "Đã kết nối" || sending} & readOnly={sending}
        Sender->>Tab1: Nhấn Enter
        Tab1->>Tab1: if (sending || readyState !== WebSocket.OPEN) return -> Chặn gửi trùng
        Tab1-->>Sender: Giữ nguyên nội dung đang soạn
    else TH4.3: Người dùng gõ văn bản vượt quá 2000 ký tự
        Tab1->>Tab1: Thuộc tính maxLength={2000} tự động chặn không cho nhập ký tự thứ 2001
    else Ô chat hợp lệ (1..2000 ký tự), đang OPEN & !sending
        Tab1->>Tab1: Nút "Gửi" được bật sáng (disabled = false)
        Sender->>Tab1: Nhấn nút "Gửi" (hoặc Enter)
        Tab1->>Tab1: try socket.send(JSON.stringify({ content: text })) -> setSending(true) (KHÔNG xóa draft ngay)

        alt TH4.3b: socket.send() phát sinh ngoại lệ cục bộ
            Tab1->>Tab1: catch -> setError("Không thể gửi tin nhắn.") & giữ nguyên draft
            Tab1-->>Sender: Báo lỗi gửi, người dùng không mất nội dung vừa gõ
        else Gửi frame thành công tới Backend
            Tab1->>Consumer1: WS Text Frame {"content": text} (không gửi username)

            Note over Consumer1, DB: KIỂM TRA BẢO VỆ, CHỐNG GIẢ MẠO & MÃ HÓA AES-256-GCM TẠI BACKEND
            Consumer1->>Consumer1: receive(text_data, bytes_data)

            alt TH4.4: Dữ liệu nhị phân (text_data is None) hoặc quá dài (len(text_data) > 16000)
                Consumer1-->>Tab1: send_json({"error": "Dữ liệu không hợp lệ hoặc quá dài."})
                Tab1->>Tab1: ws.onmessage -> setSending(false), setError(message.error), GIỮ NGUYÊN draft
                Tab1-->>Sender: Hiển thị lỗi đỏ, cho phép sửa và gửi lại
            else Kích thước hợp lệ (<= 16000 ký tự) -> Giải mã JSON
                Consumer1->>Consumer1: super().receive(text_data) -> json.loads(text_data)

                alt TH4.5: Chuỗi gửi lên sai cú pháp JSON (json.JSONDecodeError)
                    Consumer1-->>Tab1: send_json({"error": "JSON không hợp lệ."})
                    Tab1->>Tab1: ws.onmessage -> setSending(false), setError("JSON không hợp lệ."), GIỮ NGUYÊN draft
                    Tab1-->>Sender: Hiển thị cảnh báo lỗi JSON
                else Cú pháp JSON hợp lệ -> receive_json(content)
                    alt TH4.6: JSON không phải Object (VD: mảng [], số, null)
                        Consumer1-->>Tab1: send_json({"error": "Dữ liệu không hợp lệ."})
                        Tab1->>Tab1: ws.onmessage -> setSending(false), setError(message.error), GIỮ NGUYÊN draft
                    else JSON là dict -> Ép danh tính phiên & validate qua MessageSerializer
                        Consumer1->>Serializer: MessageSerializer(data={**content, "username": self.username})
                        Note over Consumer1, Serializer: Chống giả mạo: luôn ghi đè username bằng self.username đã gắn lúc connect()
                        Serializer->>Serializer: is_valid() (trim_whitespace=True, content không rỗng & <= 2000 ký tự plaintext)

                        alt TH4.7: content rỗng / toàn khoảng trắng hoặc vượt 2000 ký tự (Bypass UI)
                            Serializer-->>Consumer1: is_valid() = False (serializer.errors)
                            Consumer1-->>Tab1: send_json({"error": serializer.errors})
                            Tab1->>Tab1: ws.onmessage -> setSending(false), setError(JSON.stringify(error)), GIỮ NGUYÊN draft
                        else TH4.8: Dữ liệu hoàn toàn hợp lệ (Happy Path — Mã hóa & Lưu DB)
                            Serializer-->>Consumer1: is_valid() = True
                            Consumer1->>Serializer: serializer.save(room="general")
                            Serializer->>Crypto: encrypt_content(plaintext, room="general")
                            Crypto->>Crypto: Sinh nonce = os.urandom(12)<br/>AESGCM(CHAT_ENCRYPTION_KEY).encrypt(nonce, plaintext_bytes, aad=b"general")
                            Crypto-->>Serializer: "enc:v1:<urlsafe_base64(nonce_12B + ciphertext + gcm_tag_16B)>"
                            Serializer->>DB: INSERT INTO chat_message (room, username, content="enc:v1:...", created_at)
                            DB-->>Serializer: Bản ghi Message mới (id, created_at)
                            Serializer->>Crypto: to_representation() -> decrypt_content(stored, room="general")
                            Crypto-->>Serializer: Plaintext gốc
                            Serializer-->>Consumer1: serializer.data {id, room, username, content, created_at}
                            Consumer1->>Layer: group_send("chat.general", {type: "chat.message", message: data, sender: self.channel_name})

                            Note over Layer, ConsumerOther: CÔ LẬP PHÒNG: Consumer #3 ở group "chat.other" KHÔNG nhận được tin nhắn này

                            par Phát lại cho chính người gửi (Tab 1 - Phòng general)
                                Layer->>Consumer1: chat_message(event) -> is_own = (event["sender"] == self.channel_name) = true
                                Consumer1-->>Tab1: send_json({...message, is_own: true})
                                Tab1->>Tab1: try JSON.parse(event.data) & kiểm tra object có id, username, content
                                Tab1->>Tab1: Vì message.is_own === true -> setSending(false), setContent(""), setError("")
                                Tab1->>Tab1: Chống trùng id, gắn class "message own" (theo is_own), cuộn xuống cuối
                                Tab1-->>Sender: Hiển thị tin nhắn vừa gửi kèm thời gian (HH:mm)
                            and Phát tới các thành viên khác cùng phòng (Tab 2 - Phòng general, kể cả trùng tên hiển thị)
                                Layer->>Consumer2: chat_message(event) -> is_own = (event["sender"] == self.channel_name) = false
                                Consumer2-->>Tab2: send_json({...message, is_own: false})
                                Tab2->>Tab2: try JSON.parse(event.data) & kiểm tra object hợp lệ
                                Tab2->>Tab2: Chống trùng id, gắn class "message" (không nhầm "own" dù trùng username), không xóa draft Tab 2
                                Tab2->>Tab2: useEffect([messages]) -> Cuộn mượt xuống cuối (scrollIntoView)
                            end
                        end
                    end
                end
            end
        end
    end
```

---

## 6. Sơ đồ Rời phòng, Đăng xuất & Xử lý Mất kết nối Đột ngột

```mermaid
sequenceDiagram
    autonumber
    actor User as Người dùng
    participant App as React App<br/>(frontend/src/App.jsx)
    participant Abort as AbortController
    participant WS as Browser WebSocket
    participant Consumer as ChatConsumer<br/>(chat/consumers.py)
    participant Layer as InMemoryChannelLayer
    participant AuthAPI as Auth Logout API<br/>(Django Session)

    alt TH5.1: Người dùng chủ động bấm nút "Rời phòng"
        User->>App: Click nút "Rời phòng"
        App->>App: setSession(null), setSending(false), setError(""), setContent("")
        App->>App: Kích hoạt cleanup của useEffect([session]) -> Đặt active = false
        App->>Abort: controller.abort() (Hủy request tải lịch sử nếu đang chạy)
        App->>WS: ws.close(), gán socket.current = null
        WS->>Consumer: Gửi WebSocket Close Frame (1000 Normal Closure)
        Consumer->>Consumer: disconnect(close_code) -> kiểm tra hasattr(self, "group") and self.channel_layer
        Consumer->>Layer: async_to_sync(group_discard)("chat.{room}", self.channel_name)
        Layer-->>Consumer: Đã xóa channel khỏi group phòng
        WS-->>App: Sự kiện ws.onclose nổ ra nhưng bị bỏ qua vì active == false
        App-->>User: Quay về màn hình form "Vào phòng" (!session)

    else TH5.2: Người dùng đóng Tab trình duyệt / Tắt trình duyệt / F5 tải lại trang
        User->>WS: Đóng tab hoặc nhấn F5
        WS->>Consumer: Trình duyệt tự gửi Close Frame (1001 Going Away)
        Consumer->>Consumer: disconnect(close_code) -> kiểm tra guard hasattr(self, "group")
        Consumer->>Layer: async_to_sync(group_discard)("chat.{room}", self.channel_name)
        Layer-->>Consumer: Giải phóng bộ nhớ group trên InMemoryChannelLayer

    else TH5.3: Mất kết nối mạng Internet hoặc Server Backend bị dừng đột ngột khi đang ở trong phòng
        Consumer--xWS: Đứt kết nối TCP / WebSocket bất ngờ (Abnormal Closure 1006)
        Consumer->>Layer: group_discard("chat.{room}", self.channel_name) (nếu server còn chạy & có group)
        WS-->>App: Kích hoạt ws.onclose (trong khi active === true)
        App->>App: setSending(false) (giữ nguyên draft đang gõ), setStatus("Mất kết nối — hãy rời phòng và vào lại")
        App->>App: Tự động khóa nút "Gửi" (do status !== "Đã kết nối")
        App-->>User: Hiển thị cảnh báo mất kết nối trên thanh tiêu đề phòng, giữ nguyên văn bản chưa gửi được

    else TH5.4: Kết nối bị đóng sớm lúc handshake (VD: thiếu username -> mã 4001)
        Consumer-->>WS: self.close(code=4001) trước khi gán self.group / gọi accept()
        Consumer->>Consumer: disconnect(4001) -> hasattr(self, "group") == False -> bỏ qua group_discard an toàn (không AttributeError)
        WS-->>App: ws.onclose -> setSending(false), setStatus("Mất kết nối — hãy rời phòng và vào lại")

    else TH5.5: Người dùng bấm "Đăng xuất" (Logout)
        User->>App: Click nút "Đăng xuất"
        opt Đang ở trong phòng chat (session !== null)
            App->>App: setSession(null), setSending(false) -> active = false, controller.abort()
            App->>WS: ws.close()
            WS->>Consumer: disconnect() -> guard hasattr(self, "group") -> group_discard("chat.{room}", channel_name)
        end
        App->>AuthAPI: POST /api/auth/logout/
        AuthAPI->>AuthAPI: logout(request) -> Xóa phiên trong bảng django_session
        AuthAPI-->>App: 200 OK (Xóa cookie sessionid)
        App->>App: Xóa thông tin user, reset toàn bộ state
        App-->>User: Chuyển về màn hình Đăng nhập
    end
```

---

## 7. Tóm tắt Cấu hình Khóa & Biến Môi trường (Khởi động Backend)

```mermaid
sequenceDiagram
    autonumber
    participant Env as Biến môi trường OS
    participant Settings as config/settings.py
    participant App as Django / Daphne Server

    App->>Settings: Nạp cấu hình lúc khởi động
    Settings->>Env: Đọc DJANGO_DEBUG, DJANGO_SECRET_KEY, DJANGO_ALLOWED_HOSTS, CHAT_ENCRYPTION_KEY

    alt DJANGO_DEBUG == False (Production)
        alt Thiếu DJANGO_SECRET_KEY hoặc thiếu CHAT_ENCRYPTION_KEY
            Settings--xApp: raise RuntimeError (dừng server ngay lúc khởi động)
        else Có đủ khóa -> Giải mã Base64 URL-safe & kiểm tra len(key) == 32 byte
            alt Sai độ dài (!= 32 byte) hoặc sai Base64
                Settings--xApp: raise RuntimeError / ValueError (dừng server)
            else Khóa 256-bit hợp lệ
                Settings-->>App: Sẵn sàng chạy với AES-256-GCM & ALLOWED_HOSTS cấu hình
            end
        end
    else DJANGO_DEBUG == True (Local Development)
        opt Chưa đặt CHAT_ENCRYPTION_KEY
            Settings->>Settings: Suy dẫn khóa dev 32 byte từ SECRET_KEY (SHA-256)
        end
        Settings-->>App: Sẵn sàng chạy môi trường local
    end
```
