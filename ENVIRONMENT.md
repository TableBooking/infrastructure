# Bộ env cho máy chạy TableBooking

**Bộ manager từ Docker Hub:** file nguồn duy nhất là `manager/settings.env` (4 URL Supabase Auth, Operations, Booking, Payment). Runtime sinh riêng trong `manager/runtime/`; setup không sửa file nguồn và từ chối thiếu URL. Xem [manager/README.md](manager/README.md). Các mục dưới đây mô tả bộ phát triển từ source cũ, không phải quy trình manager.

Có hai file nguồn cần quản lý. Các env service còn lại được setup sinh đầy đủ, không cần điền mật khẩu lặp lại từng nơi.

| File nguồn | Nội dung |
| --- | --- |
| `.env` | RabbitMQ: admin, tài khoản riêng của 5 service, vhost, network và host ports |
| `generated/platform/settings.env` | URI Supabase của Booking/Payment, ports ứng dụng, mật khẩu DB local còn lại, manager bootstrap, ngân hàng và SePay HMAC secret |

Source platform cũng nhận `AUTH_DATABASE_URL` và `OPERATIONS_DATABASE_URL` nếu được điền; hai service này dùng Supabase khi có URI, giữ cấu hình local khi không có. CA riêng dùng `AUTH_DB_SSL_CA_PATH` / `OPERATIONS_DB_SSL_CA_PATH`. Auth dùng `public`, Operations dùng schema `operations`; manager mode yêu cầu cả 4 URI, không dùng fallback này.

## Máy mới

Đặt các repo cạnh nhau theo [PLATFORM.md](PLATFORM.md), bao gồm `payment-service` và đúng tên thư mục **`operations-service`**. Mở terminal tại `infrastructure`:

```powershell
New-Item -ItemType Directory -Force generated/platform | Out-Null
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
if (-not (Test-Path generated/platform/settings.env)) {
  Copy-Item config/platform.settings.env.example generated/platform/settings.env
}
# Điền BOOKING_DATABASE_URL và PAYMENT_DATABASE_URL trong settings trước khi setup.
npm run platform:setup
```

Các mật khẩu để trống trong template được sinh ngẫu nhiên, độc lập. Không dùng lại mật khẩu/secret của người khác. Mở `generated/platform/settings.env`, điền ngân hàng của mình nếu test thanh toán rồi đặt `PAYMENT_ENABLED=true`. SePay phải dùng cùng `SEPAY_WEBHOOK_SECRET` của máy đó. Xem [hướng dẫn SePay và tunnel](SEPAY-LOCAL-TESTING.md).

Điền `BOOKING_DATABASE_URL` và `PAYMENT_DATABASE_URL` trong settings bằng URI PostgreSQL từ **Supabase → Connect → Direct connection hoặc Session pooler (5432)**. Setup từ chối URI trống hoặc Transaction pooler (6543), không tự quay về database local. Password trong URI cần URL-encode. Đây là kết nối PostgreSQL qua `pg`, không dùng Supabase API key.

Mặc định mỗi service dùng schema riêng `booking`/`payment`; có thể cùng project Supabase hoặc hai project riêng. Migration tạo schema và bảng, gồm lịch sử migration riêng. Tài khoản chạy migration phải có quyền tạo schema/bảng. Để giữ bảng Supabase hiện có trong `public` trên hai project riêng, đặt `BOOKING_DB_SCHEMA=public` và `PAYMENT_DB_SCHEMA=public`. Không dùng chung schema cho hai service trong cùng database.

TLS luôn xác minh certificate và hostname (`sslmode=verify-full`). Nếu project cần CA riêng, tải certificate từ **Database Settings**, điền đường dẫn trên host vào `BOOKING_DB_SSL_CA_PATH`/`PAYMENT_DB_SSL_CA_PATH`; đường dẫn tương đối tính từ `infrastructure/`. Setup mount certificate vào đúng container migration/runtime. Bỏ trống dùng CA bundle của máy. Giữ các schema backend ngoài danh sách Exposed schemas của Supabase Data API.

Sau khi lưu:

```powershell
npm run platform:up
npm run platform:check
```

## Những file được tạo

| File trong `generated/platform/` | Dùng cho |
| --- | --- |
| `auth.env` | Auth, JWT private-key mount path, bootstrap manager |
| `booking.env` | Booking DB, RabbitMQ và JWT public-key path |
| `operations.env` | Operations DB/schema, TLS CA, RabbitMQ và JWT |
| `payment.env` | Payment DB/broker/JWT, tiền cọc, bank account và HMAC |
| `tracking.env` | Tracking runtime DB, TLS, queue và JWT |
| `tracking-migrate.env` | Tracking migration role |
| `notification.env` | Notification runtime DB, TLS, queue, SMTP Mailpit |
| `notification-migrate.env` | Notification migration role |
| `gateway.env` | URL nội bộ từng service, JWT và CORS |
| `postgres.env` | PostgreSQL provisioning và các mật khẩu service |
| `compose.env` | Ports và đường dẫn key Auth trên máy hiện tại |
| `build-ca.pem` | Gói CA đầy đủ cho database khi không chỉ định CA riêng |
| `npm-ca.pem` | CA hệ điều hành và CA bổ sung cho npm trong Docker build, loại trùng theo fingerprint |

Docker BuildKit giới hạn mỗi build secret ở 500 KiB. Setup sinh riêng `npm-ca.pem` để không lặp lại toàn bộ CA có sẵn trong Node của image, đồng thời giữ xác minh TLS. Nếu gói này vẫn vượt giới hạn sau khi loại trùng, setup báo lỗi trước khi build và không cắt bỏ chứng chỉ.

`generated/*.host.env` và `generated/*.docker.env` là cấu hình broker riêng theo từng service. Kết nối `rabbitmq`, `postgres`, `auth`, `payment` là hostname trong Docker network, không dùng nguyên các URL đó để chạy process trực tiếp trên host.

Setup tạo/tái sử dụng Auth keys và PostgreSQL CA riêng trên máy. File env chỉ chứa đường dẫn tới key/certificate, không chứa nội dung private key. Không copy `compose.env` từ máy khác: đường dẫn tuyệt đối phải được sinh lại bằng `platform:setup`.

Web trong Compose gọi API qua Nginx cùng origin; không cần đưa secret backend vào env frontend. Booking và Payment dùng Supabase; Auth, Operations, Tracking và Notification vẫn dùng PostgreSQL local. Database/volume local cũ được giữ nguyên; thay URI không sao chép dữ liệu cũ sang Supabase. Nếu cần giữ lịch sử booking/cọc đang hoạt động, phải chuyển dữ liệu và outbox/inbox trước khi đổi môi trường nhận traffic.

`npm run payment-test:up` dùng database local của stack kiểm thử riêng, kể cả khi settings chứa URI Supabase. Không dùng bộ kiểm thử này để tạo giao dịch trên Supabase thật. Lần `platform:setup` tiếp theo sinh lại cấu hình Supabase cho platform chính.

## Máy đã có dữ liệu

Giữ nguyên `.env` và `settings.env` hiện có. Không chép template trống đè lên và không xóa volume để cập nhật cấu hình. Đổi mật khẩu trong env không tự thay mật khẩu của role đã tồn tại trong database hoặc admin RabbitMQ.

Sau khi sửa cấu hình hợp lệ, chạy `npm run platform:up` để sinh lại runtime env và recreate container cần thiết. Sửa trực tiếp `payment.env` hoặc các file runtime có thể bị lần setup sau ghi đè.

`.env`, `generated/`, khóa riêng và env thực tế được Git ignore. Repo chỉ chứa template không có secret. Bộ env hiện tại xuất riêng là bản cấu hình riêng tư của chủ máy, không phải bộ mẫu để gửi cho cả nhóm.
