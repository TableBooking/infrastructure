# Cấu hình database Supabase cho sáu service

Hai file nguồn là `.env` cho RabbitMQ và `generated/platform/settings.env` cho database, cổng, manager và thanh toán. Runtime env được sinh từ settings; không đưa chuỗi kết nối vào image, frontend hoặc Git.

Trên máy mới, copy `config/platform.settings.env.example` thành `generated/platform/settings.env`. Trên máy đã có dữ liệu, giữ nguyên settings và bổ sung các biến còn thiếu.

| Service | URI trong settings | Schema |
| --- | --- | --- |
| Auth | `AUTH_DATABASE_URL` | `public` |
| Booking | `BOOKING_DATABASE_URL` | `booking`, có thể cấu hình |
| Operations | `OPERATIONS_DATABASE_URL` | `operations` |
| Tracking | `TRACKING_DATABASE_URL` | `tracking` |
| Notification | `NOTIFICATION_DATABASE_URL` | `notification` |
| Payment | `PAYMENT_DATABASE_URL` | `payment`, có thể cấu hình |

Tracking và Notification cần thêm `TRACKING_MIGRATION_DATABASE_URL` và `NOTIFICATION_MIGRATION_DATABASE_URL`. Mỗi URI migrator phải trỏ tới cùng host/database với URI runtime tương ứng và dùng login khác. Role runtime chỉ có quyền nghiệp vụ; role migrator sở hữu schema và lịch sử migration. Dùng bootstrap của từng service để provision role/schema trước lần migration đầu.

Lấy URI PostgreSQL tại Supabase **Connect → Direct hoặc Session pooler, cổng 5432**, có username và password được URL-encode. Không dùng Transaction pooler 6543, URL HTTPS hay API key. Thiếu URI, URI local hoặc placeholder thì setup báo lỗi trước khi ghi lại runtime; không có fallback PostgreSQL local.

Đường dẫn CA tùy chọn là `AUTH_DB_SSL_CA_PATH`, `BOOKING_DB_SSL_CA_PATH`, `OPERATIONS_DB_SSL_CA_PATH`, `TRACKING_DB_SSL_CA_PATH`, `NOTIFICATION_DB_SSL_CA_PATH`, `PAYMENT_DB_SSL_CA_PATH`. Đường dẫn tương đối tính từ `infrastructure/`; để trống dùng CA bundle của hệ điều hành. Nếu certificate của project chưa nằm trong trust store, tải CA tại Supabase Database Settings và điền đường dẫn đúng. TLS luôn xác minh certificate và hostname.

Setup xử lý TLS theo driver: Auth/Booking/Payment dùng URI xác minh đầy đủ; Operations/Tracking/Notification dùng `DB_SSL` hoặc `DB_SSL_ENABLED` và CA riêng. Các tham số SSL trong URI được chuẩn hóa để không ghi đè cấu hình xác minh của driver.

```powershell
npm run platform:setup
npm run platform:up
npm run platform:check
```

`platform:up` chạy migration, không tự seed bàn demo. Khi database trống, tạo nhà hàng, khu vực, ca và bàn qua tài khoản quản lý. Auth giữ tài khoản manager hiện có, không đổi mật khẩu hoặc tự nâng quyền. Operations chỉ provision schema khi chưa tồn tại và từ chối schema thuộc login khác.

Các file được sinh gồm `auth.env`, `booking.env`, `operations.env`, `tracking.env`, `notification.env`, `payment.env`, hai file `*-migrate.env`, `gateway.env`, `compose.env` và CA bundle. Runtime Tracking/Notification không chứa URI migrator. `compose.env` chứa đường dẫn key/certificate trên máy hiện tại; cần sinh lại khi đổi máy.

Bộ Compose chính không tạo container PostgreSQL. Database, volume và env local cũ không bị xóa; thay URI không sao chép dữ liệu cũ lên Supabase. Cần chuyển dữ liệu, outbox và inbox riêng nếu muốn giữ lịch sử đang hoạt động.

`payment-test:up` là bộ kiểm thử tách biệt, dùng overlay `compose.test-databases.yaml` và env trong `generated/payment-e2e/platform/`; không dùng database Supabase thật hoặc ghi đè runtime của platform chính. Không dùng overlay này khi chạy ứng dụng.

Dùng [deploy/manager](deploy/manager/README.md) để chạy bằng image. Khai báo image và service trong `compose.yaml`, điền sáu URI và hai URI migrator trong `settings.env`, rồi chạy `run.ps1` hoặc `run.sh`. Giữ riêng `settings.env`, `services/*.env` và `runtime/`. Khi chạy từ source, `platform:setup` giữ giá trị và ghi chú trong `generated/platform/settings.env`, bổ sung mặc định còn thiếu và sinh lại các file runtime của service.

CA cho database và npm build được tạo riêng: `build-ca.pem` giữ trust store của kết nối database, `npm-ca.pem` chỉ bổ sung các CA cần thiết ngoài trust store của Node trong image. Bundle npm vượt giới hạn BuildKit sẽ báo lỗi, không cắt bớt certificate hoặc tắt xác minh TLS.
