# Chạy các repository cùng nhau

Overlay [compose.platform.yaml](./compose.platform.yaml) chạy web-client và 6 domain service và API Gateway: Auth, Booking, Operations, Payment, Tracking, Notification, API Gateway. Web-client gọi Gateway qua Nginx cùng origin; Booking/Operations trao đổi command, Tracking/Notification nhận lifecycle độc lập qua RabbitMQ theo hợp đồng V2. Mailpit nhận email demo trong mạng local.

## Khởi động

Đặt các repository cạnh nhau, giữ đúng tên thư mục:

```text
KTHDV/
  infrastructure/
  Api-gateway/
  auth-service/
  booking-service/
  operations-service/
  payment-service/
  tracking-service/
  notification-service/
  web-client/
```

Yêu cầu Docker Desktop/Engine + Compose v2 và Node.js 24.15+ thuộc nhánh 24. Chạy từ thư mục Infrastructure:

```powershell
npm run platform:up
npm run platform:check
npm run platform:smoke
```

Trước lần chạy đầu, điền URI Supabase của cả sáu service và URI migrator riêng của Tracking/Notification vào `generated/platform/settings.env` theo [hướng dẫn cấu hình Supabase](ENVIRONMENT.md). Tất cả database ứng dụng dùng PostgreSQL Supabase qua Direct hoặc Session pooler cổng 5432, xác minh TLS/hostname. Thiếu bất kỳ URI nào thì setup dừng trước khi ghi runtime env, không quay về DB local.

`platform:up` chuẩn bị cấu hình, build frontend, sáu domain service và Gateway từ source, kiểm tra schema Operations và chạy migration trước service, đợi bootstrap RabbitMQ và các service healthy. Không chạy PostgreSQL local hoặc tự seed bàn demo vào Supabase. Không cần chạy Compose riêng của từng repository hoặc cài npm dependencies trên host cho lệnh platform.

| Thành phần | Truy cập |
| --- | --- |
| Web-client | http://127.0.0.1:5174 |
| Gateway, tất cả API | http://127.0.0.1:8081 |
| Gateway readiness | http://127.0.0.1:8081/health/ready |
| Catalog công khai | http://127.0.0.1:8081/api/restaurants/current |
| RabbitMQ Management | http://127.0.0.1:15672 |
| Mailpit, xem email đã gửi | http://127.0.0.1:8025 |
| Các API service phía sau Gateway | Chỉ trong Docker network |
| Database PostgreSQL của cả sáu service | Supabase Direct/Session pooler :5432 qua TLS |

Các cổng HTTP nội bộ được tách riêng theo service. Trong platform, Gateway gọi các địa chỉ sau; các cổng này không được publish ra host:

| Service | Địa chỉ trong Docker network | API qua Gateway |
| --- | --- | --- |
| Auth | `http://auth:3001` | `/api/auth`, `/api/users` |
| Booking | `http://booking:3002` | `/api/bookings` |
| Operations | `http://operations:3003` | `/api/operations`, catalog công khai |
| Tracking | `http://tracking:3004` | `/api/tracking` |
| Notification | `http://notification:3005` | `/api/notifications` |
| Payment | `http://payment:3006` | `/api/payments`, webhook SePay |

Khi nâng cấp từ Booking cổng `3004`, chạy `npm run platform:up` để sinh lại `booking.env`/`gateway.env`, build image và cập nhật container. Nếu chạy Booking trực tiếp trên host, đặt `PORT=3002` trong `.env` riêng; Compose độc lập cũng publish Booking ở `127.0.0.1:3002`.

Manager local được tạo bằng CLI của Auth. Email/mật khẩu nằm trong file riêng [generated/platform/settings.env](./generated/platform/settings.env), biến `BOOTSTRAP_MANAGER_EMAIL` và `BOOTSTRAP_MANAGER_PASSWORD`. Đăng nhập bằng `POST /api/auth/login`. Manager hiện có được giữ nguyên; setup không nâng quyền hoặc đặt lại mật khẩu của tài khoản có sẵn. Tài khoản RabbitMQ admin lấy từ [.env](./.env).

Muốn đổi cổng, sửa `PLATFORM_GATEWAY_PORT` / `PLATFORM_WEB_PORT` / `PLATFORM_MAILPIT_PORT` trong file settings rồi chạy lại `platform:up`; setup đồng bộ trusted origins cho localhost và 127.0.0.1. Mặc định không dùng 5173/8080 đang có ứng dụng khác. SMTP Mailpit chỉ mở trong Docker network ở cổng 1025.

## Kết nối và ranh giới service

```mermaid
flowchart LR
    Client[Web-client :5174] -->|same-origin /api qua Nginx| Gateway
    Gateway -->|HTTP /api/auth, /api/users| Auth
    Gateway -->|HTTP /api/bookings| Booking
    Gateway -->|HTTP catalog, /api/operations| Operations
    Gateway -->|HTTP /api/payments| Payment
    SePay -->|HTTPS tunnel + HMAC| Gateway
    RabbitMQ -->|booking/state| Payment
    Payment -->|deposit-updated| RabbitMQ
    RabbitMQ -->|deposit-updated| Operations
    Gateway -->|HTTP /api/tracking| Tracking
    Gateway -->|HTTP /api/notifications| Notification
    Booking -->|requested, cancel-requested| RabbitMQ
    RabbitMQ -->|command queue| Operations
    Operations -->|state-changed, cancellation-rejected| RabbitMQ
    RabbitMQ -->|lifecycle queue| Booking
    RabbitMQ -->|tracking.lifecycle.q| Tracking
    RabbitMQ -->|notification.lifecycle.q| Notification
    Notification -->|SMTP demo| Mailpit
```

- Auth ký JWT RS256; Gateway và mọi resource service dùng cùng public key, issuer và audience. Private key chỉ mount vào Auth runtime. Setup tái sử dụng key trong [auth-service/keys](../auth-service/keys/), tạo bằng script của Auth nếu chưa có, từ chối key không khớp.
- Auth, Booking, Operations, Tracking, Notification và Payment đều dùng Supabase. Auth dùng `public`; Operations/Tracking/Notification dùng schema cố định cùng tên; Booking/Payment mặc định `booking`/`payment`. Các service không đọc/ghi dữ liệu của nhau. Cần tài khoản có quyền riêng hoặc project riêng để cô lập quyền truy cập.
- Tracking và Notification dùng URI runtime và migrator riêng trong cùng project. Các role/schema đã được chủ project provision bằng bootstrap của từng service; setup không tự đổi mật khẩu hay cấp quyền từ tài khoản runtime. Runtime không nhận URI migrator. Migration tạo các bảng còn thiếu, history Tracking giữ tính append-only theo quyền đã cấp.
- Năm consumer dùng đúng tài khoản RabbitMQ của mình. Infrastructure provision đủ 15 queue trước; mỗi service chỉ redeclare queue thuộc quyền của mình. Tracking/Notification dùng `MQ_TOPOLOGY_MODE=shared`, `MQ_RETRY_DELAYS_MS=5000,5000,5000`, tối đa 3 retry. Exchange retry/DLX là `direct`, routing key retry/DLQ bằng tên queue chính. Chế độ `standalone` mặc định của hai repo vẫn giữ lịch retry riêng cũ.
- Booking dùng request ID do Gateway tạo làm correlation ID cho response và event.
- Cấu hình sinh trong [generated/platform/](./generated/platform/) được Git bỏ qua. Sửa URI Supabase trong `settings.env`, không sửa runtime env được sinh tự động. Thay URI không tự chuyển dữ liệu từ local. Các volume local cũ không bị xóa và không thuộc bộ Compose chính mới.
- [Dockerfile tích hợp](./docker/service.Dockerfile) dùng Node 24 pin digest, build theo lockfile, runtime user `node`. Build context loại khóa, env và dependencies của host. CA của hệ điều hành được đưa vào bước npm dưới dạng BuildKit secret; vẫn xác minh TLS.

## Kiểm tra và vận hành

Kịch bản test theo từng vai trò, các nhánh trạng thái và kết quả mong đợi: [Flow kiểm thử toàn bộ hệ thống](./TESTING.md).

`platform:check` kiểm tra health của mười container đang chạy, HTTP Gateway, frontend, SPA fallback, API proxy và Mailpit. Readiness Tracking/Notification kiểm tra cả database Supabase và consumer RabbitMQ. Chỉ chạy `platform:smoke` trên môi trường kiểm thử riêng với dữ liệu/ngân hàng Sandbox; phép thử tạo tài khoản và booking:

- JWT, cookie refresh/rotation/logout qua proxy, RBAC và ownership.
- Concurrent idempotency, xung đột payload và correlation ID.
- `QUEUED → REQUESTED v1 → CONFIRMED v2 → CANCELLED v3` qua outbox/RabbitMQ/inbox của hai service.
- Cancellation `ACCEPTED` và `REJECTED`, projection không lùi version.
- Tracking status/timeline đủ phiên bản 1/2/3, đúng thứ tự, không có gap và bảo vệ ownership.
- Thông báo in-app, số chưa đọc, read/read-all; không sinh thông báo lifecycle mới khi hủy bị từ chối.
- Ba email REQUESTED/CONFIRMED/CANCELLED thực sự có trong Mailpit. Smoke đợi email từng trạng thái trước khi chuyển tiếp; worker có thể bỏ qua email cũ nếu sự kiện mới hơn đã đến.
- Lưu và áp dụng snapshot tùy chọn email/in-app cho sự kiện mới. Tắt thông báo không chặn Tracking hoặc Booking.
- Năm account AMQP riêng; TLS xác minh CA; runtime/migrator và database được cô lập.

Smoke giữ fixture để xem lại, không purge queue. Cần chuẩn bị bàn thử `T02`, ca dinner và dữ liệu catalog trên project Sandbox; bộ platform không tự seed chúng vào Supabase. Nếu chạy smoke liên tục trong một phút có thể chạm rate limit Auth của Gateway; chờ cửa sổ giới hạn rồi chạy lại.

```powershell
npm run platform:status
npm run check
npm run platform:stop
# Khởi động lại, giữ dữ liệu/credentials:
npm run platform:up
```

`platform:stop` dừng application và Mailpit, giữ volume và broker/backlog. Database trên Supabase không bị dừng. Xem log bằng Compose với đầy đủ env/overlay:

```powershell
docker compose --env-file .env --env-file generated/platform/compose.env `
  -f compose.yaml -f compose.dev.yaml -f compose.platform.yaml `
  logs --tail=80 web gateway auth booking operations tracking notification mailpit
```

## Phạm vi hiện có

Frontend bật timeline và thông báo mặc định; dữ liệu từ các service thật, không giả lập thành công khi API lỗi. Các sự kiện đã nằm trong queue trước khi cài consumer được xử lý khi Tracking/Notification khởi động. Tùy chọn notification chỉ áp dụng cho sự kiện mới, không sửa các job cũ.

Đây là môi trường tích hợp local với HTTP trên loopback và một broker. Email được Mailpit thu lại để xem thử, không gửi ra hộp thư bên ngoài. Gửi thật cần SMTP provider; production cần HTTPS, secrets và chính sách vận hành riêng. Chưa triển khai lên VPS hoặc cấu hình HA.

## Contract và kiểm thử mới

Xem [MICROSERVICES.md](./MICROSERVICES.md) về shared contracts, database ownership và failure isolation; [SEPAY-LOCAL-TESTING.md](./SEPAY-LOCAL-TESTING.md) về tài khoản ngân hàng/webhook riêng cho mỗi máy. Dùng `payment-test:*` khi kiểm tra luồng có đặt cọc; `platform:smoke` là luồng baseline và không thay thế kiểm thử Payment.
