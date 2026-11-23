# Đối chiếu sequence với triển khai

Nguồn: sáu file drawio do người dùng cung cấp: Tổng quan, User Registration, User Login, Vào phòng/Bắt tay/Tải lịch sử, Soạn thảo/Gửi/Phát tán, Rời phòng/Đăng xuất/Mất kết nối.

## Quy tắc chuyển từ sơ đồ sang phiên bản hiện tại

Sơ đồ chat mô tả bản cũ dùng username tự nhập và phòng dạng `general`. Phiên bản hiện tại đã có session đăng nhập, UUID phòng và quyền thành viên. Giữ các ràng buộc đó: không mở lại phòng ẩn danh, không cho client tự chọn danh tính người gửi. Các nhánh vòng đời, lỗi mạng, JSON, giới hạn tin, history và broadcast được áp dụng vào phiên bản có xác thực.

- Tên phòng hiển thị vẫn 1–80 ký tự; URL phải có UUID hợp lệ. Không áp dụng regex slug 1–50 lên tên hiển thị vì đó là quy tắc định danh của phiên bản cũ.
- Username mới: 3–40 ký tự chữ ASCII/số/_/-. Danh tính tin nhắn lấy từ session; trường username do client gửi bị bỏ qua, không yêu cầu trường này trong payload WebSocket.
- Đăng nhập giữ tương thích tài khoản cũ (kể cả username dưới 3 ký tự hay mật khẩu cũ dưới 8 ký tự). Quy tắc mới được áp dụng lúc đăng ký. Kiểm tra không rỗng, giới hạn đầu vào và xác thực backend vẫn có.
- Đăng ký nhận username/email/password/confirmPassword, hỗ trợ alias password1/password2. Thành công tự đăng nhập vào màn hình phòng (một trong hai đích được thể hiện trong sơ đồ).
- Sơ đồ tổng quan ghi 16000 byte, sơ đồ chi tiết dùng len(text_data). Triển khai dùng 16000 byte UTF-8 để không bỏ lọt gói Unicode lớn.

## Ma trận nhánh

| Nhóm / nhánh | Hành vi thực hiện | Mã nguồn / kiểm thử |
| --- | --- | --- |
| TH1.1–1.5 | Chặn thiếu trường, username sai định dạng, email sai, mật khẩu ngắn/không khớp; focus ô sai; backend kiểm tra lại khi bypass UI | AuthForm.jsx, authValidation.js; service/auth_validation.py; tests frontend + test_auth_sequences.py |
| TH1.6 | Gọi đủ Django password validators với username và email của người dùng; lỗi 400 có lý do | service/auth.py; kiểm thử mật khẩu phổ biến, số, giống email |
| TH1.7 | Username/email trùng trả 409; email chuẩn hóa lowercase; bảng RegistrationEmail giữ unique cho đăng ký qua API và transaction tránh user lưu dở khi xung đột | database/users.py, service/auth.py; tests legacy email, duplicate email và IntegrityError |
| TH1.8 | Network error/502/503/504 hiển thị lỗi kết nối, bỏ loading | api.js và AuthForm.jsx; api.test.js |
| TH1.9 | Lưu email, password hash; 201 với id/username/message và session; hiển thị đăng ký thành công | test_registration_success_unique_identity_and_hash |
| TH2.1–2.3 | Chặn rỗng/thiếu, trim username nhưng không trim mật khẩu; giữ ngoại lệ tương thích tài khoản cũ nêu trên | authValidation.js, LoginForm |
| TH2.4–2.5 | Lỗi mạng rõ ràng; CSRF thiếu/sai trả JSON 403, yêu cầu tải lại trang | api.js; api/errors.py:csrf_failure |
| TH2.6 | 5 lần sai / 5 phút; khóa 300 giây từ lần thứ 5, HTTP 429 + Retry-After; nút đăng nhập đếm ngược; bộ đếm lưu database, dùng chung giữa các worker | database/throttle.py, service/auth.py; expiry/reset tests |
| TH2.7–2.9 | Sai username và sai password dùng cùng lỗi 401; chỉ báo disabled 403 khi mật khẩu tài khoản vô hiệu hóa đúng | test_login_wrong_missing_disabled_and_legacy_account |
| TH2.10 | Django authenticate/login, tạo session cookie, vào danh sách phòng | tests API và Test-Local.ps1 |
| TH3.1–3.3 | Username lấy từ user đã xác thực; chọn phòng được cấp quyền; URL UUID sai bị đóng thay vì chạy consumer chat | api/routing.py, InvalidPathConsumer; test_binary_utf8_packet_limit_and_invalid_path |
| TH3.4–3.5 | Chặn origin ngoài allowed hosts, anonymous/nonmember; lỗi kết nối hiển thị và khóa Gửi | test_websocket_denies_anonymous_outsider_and_bad_origin; chatConnection.js |
| TH3.6 | Rời phòng đóng socket 1000, abort history; bỏ callback trễ/AbortError | chatConnection.js; frontend tests |
| TH3.7 | History lỗi hiển thị cảnh báo, giữ WebSocket để tiếp tục chat | history HTTP error frontend test |
| TH3.8–3.9 | History rỗng có gợi ý; lấy 100 tin mới nhất trả cũ đến mới; merge realtime/history theo id và sort | database/messages.py; API history + merge frontend tests |
| TH4.1–4.3 | Khóa Gửi khi trống/mất kết nối; guard trong submit; maxLength 2000 và guard send; nếu send ném lỗi giữ draft | chatConnection.js và App.jsx; send tests |
| TH4.4–4.5 | Bỏ binary, text trên 16000 byte hoặc JSON hỏng, trả error và giữ server hoạt động | consumers.py; tests binary/UTF-8/JSON |
| TH4.6–4.8 | Kiểm tra JSON object và content bắt buộc, không trắng, tối đa 2000; username từ session như ngoại lệ đã nêu | serializers.py; test_broadcast_identity_and_validation |
| TH4.9 | Lưu trước khi broadcast, phát cả người gửi và các thành viên cùng phòng; phòng khác không nhận; khử trùng id, phân biệt own, hiển thị giờ, cuộn xuống cuối | API/WebSocket tests; App.jsx; Test-Local.ps1 |
| TH5.1–5.2 | Rời phòng không xóa tư cách thành viên; cleanup active=false, abort fetch, close socket; disconnect discard room/session groups. Reload/đóng tab do trình duyệt đóng kết nối | chatConnection.js; test_disconnect_discards_room_and_session_groups |
| TH5.3 | Mất kết nối hiển thị yêu cầu rời/vào lại, khóa Gửi; không tự reconnect theo sơ đồ | network close frontend test |
| TH5.4 | Đóng connection và hủy history trước khi POST logout; backend xóa session và phát session.revoked; về login sau khi thành công | Rooms.logout, api/views/auth.py, consumers.py; logout WebSocket test |

## Dữ liệu và vận hành

Migration mới `chat/database/migrations/0003_loginthrottle_registrationemail.py` không sửa mật khẩu/tin nhắn cũ. Không tự thêm email cho tài khoản cũ. Email đã có trong auth_user cũng được kiểm tra khi đăng ký. Nếu chỉnh email bằng admin hoặc cách khác ngoài API đăng ký, cần đồng bộ bảng giữ email; hiện app chưa có chức năng đổi email.

Rate limit dùng hash của REMOTE_ADDR + username, không tin header IP do client tự gửi. Sau reverse proxy, REMOTE_ADDR có thể là địa chỉ proxy. Đây là bảo vệ đăng nhập ở cấp app, không thay thế giới hạn request/tin nhắn ở production. Các bucket hết hạn được reset khi có lần thử tiếp theo; có thể dọn bản ghi hết hạn theo lịch khi triển khai thật.

## Kiểm chứng

- 17 tests backend trên SQLite: API, service, auth, quyền phòng, WebSocket và cleanup.
- 11 tests frontend bằng Node test runner: form, HTTP error, retryAfter, race history/realtime, disconnect, abort, gửi tin, dữ liệu server không hợp lệ và chỉ xóa draft khi chính kết nối gửi nhận xác nhận.
- `npm run build` đạt.
- `Test-Local.ps1 -BaseUrl http://127.0.0.1:5173` đạt: hai tài khoản riêng, CSRF/session qua Vite, tạo phòng, thêm thành viên, hai WebSocket thật và lịch sử database.
- Chưa chạy lại bộ tests trên PostgreSQL/Redis trong lần thay đổi này; Docker cần build lại và migrate trước khi dùng.
- Chưa kiểm tra thao tác bấm/nhập trên trình duyệt thật trong lần thay đổi này; cần thử thủ công hai cửa sổ, refresh, đóng tab và tắt mạng khi demo.

Tài liệu Django liên quan: [password validation](https://docs.djangoproject.com/en/5.2/topics/auth/passwords/) và [Django authentication](https://docs.djangoproject.com/en/5.2/topics/auth/default/).
