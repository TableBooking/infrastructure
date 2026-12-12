# DinnerDeserve: bộ chạy dành cho manager

Chỉ cần Docker Desktop/Engine với Compose v2, bộ file trong thư mục này, sáu URI PostgreSQL Supabase và hai URI migrator riêng. Không cần source các service, Node.js hoặc build image trên máy manager.

Auth, Operations, Booking, Payment, Tracking và Notification đều dùng database Supabase của nhóm. Bộ Compose không tạo PostgreSQL local. RabbitMQ và Mailpit chạy bằng container. Tất cả container cùng network `dinnerdeserve_backend` do Compose tạo. Booking dùng cổng nội bộ 3002, Tracking dùng 3004.

## Lần đầu

1. Copy `settings.env.example` thành `settings.env`.
2. Điền `AUTH_DATABASE_URL`, `OPERATIONS_DATABASE_URL`, `BOOKING_DATABASE_URL`, `PAYMENT_DATABASE_URL`, `TRACKING_DATABASE_URL`, `NOTIFICATION_DATABASE_URL` và hai URI `TRACKING_MIGRATION_DATABASE_URL`/`NOTIFICATION_MIGRATION_DATABASE_URL`. Mỗi observer dùng login runtime và migrator khác nhau trong cùng host/database. Lấy URI PostgreSQL có username/password tại Supabase **Connect → Session pooler (5432)** hoặc Direct; không dùng URL HTTPS hay API key. Password cần URL-encode. Mỗi service có thể thuộc project riêng. Auth dùng `public`; Operations/Tracking/Notification dùng schema cùng tên; Booking/Payment dùng `booking`/`payment`.
3. Nếu project dùng CA riêng, tải certificate tại Database Settings, đặt trong `certs/`, rồi điền đường dẫn tương ứng như `AUTH_DB_SSL_CA_PATH=certs/auth-ca.crt`. TLS luôn xác minh certificate và hostname.
4. Trên Windows, chạy:

```powershell
powershell -ExecutionPolicy Bypass -File .\run.ps1
```

Linux/macOS:

```sh
sh run.sh
```

Script chạy image setup để sinh cấu hình, kéo các image từ `tientran05/dinnerdeserve`, rồi chạy `docker compose up -d --no-build --wait`. URL Supabase không bao giờ được đưa vào image. `settings.env` không bị script sửa; thiếu URL sẽ dừng, không chuyển về database local.

Web: http://127.0.0.1:5174. API Gateway: http://127.0.0.1:8081. Email thử nghiệm: http://127.0.0.1:8025. RabbitMQ Management: http://127.0.0.1:15672.

Tài khoản quản lý dùng email trong `settings.env`; nếu password để trống, mật khẩu được sinh một lần và lưu trong `runtime/platform/settings.env`. Tài khoản đã có được giữ nguyên, không đổi mật khẩu hay nâng quyền tự động. Khách có thể tự đăng ký qua website.

## Những file cần hiểu

| File/thư mục | Vai trò |
| --- | --- |
| `settings.env` | File duy nhất manager chỉnh sửa: 6 URI service, 2 URI migrator, CA, cổng và tùy chọn |
| `compose.yaml` | Dùng image từ Hub, không có build hoặc tham chiếu source |
| `.env` | Tự sinh: phiên bản image và cổng cho Compose |
| `runtime/` | Tự sinh: khóa JWT, mật khẩu RabbitMQ, env và CA cho từng service |

Giữ nguyên `runtime/` khi khởi động lại để giữ khóa và mật khẩu. Không gửi `settings.env` hoặc `runtime/` cho người khác và không commit chúng. Muốn đổi URI/cổng, sửa `settings.env`, chạy lại `run.ps1`/`run.sh`.

Migration được chạy trước service để bổ sung cấu trúc còn thiếu; không xóa dữ liệu. Không tự seed bàn demo vào Supabase của nhóm. Nếu database trống, manager tạo nhà hàng, khu vực, ca và bàn qua giao diện quản lý. Operations yêu cầu schema `operations` do tài khoản kết nối sở hữu; job provision chỉ tạo nếu chưa tồn tại, không nhận lại schema của người khác.

Các database hiện có cần đúng lịch sử migration của từng service. Chạy lại không đặt lại database, tài khoản hoặc mật khẩu. Thanh toán mặc định tắt; chỉ bật sau khi điền ngân hàng và webhook SePay của chính môi trường đó.

## Các lần sau

```powershell
docker compose up -d --no-build --wait
docker compose ps -a
docker compose logs --tail=80
docker compose stop
```

## Lấy bộ cấu hình trực tiếp từ image

Nếu không có thư mục cấu hình, tạo một thư mục trống rồi chạy trong PowerShell:

```powershell
docker run --rm --mount "type=bind,source=${PWD},target=/deploy" tientran05/dinnerdeserve:setup-20261212.1 init
```

Sau đó điền `settings.env` và chạy `run.ps1`. Trên Linux/macOS dùng `--user "$(id -u):$(id -g)"` và `source=$(pwd)` để file thuộc người dùng hiện tại.

Bản phát hành hiện tại dành cho Docker Linux `amd64` (Windows Docker Desktop chạy Linux containers cũng dùng được). Máy ARM có thể cần bật emulation; đây chưa phải image native ARM.
