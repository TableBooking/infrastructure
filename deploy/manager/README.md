# Quản lý image và network trong deploy/manager

Dùng Docker Compose v2 từ thư mục này. `compose.yaml` là cấu hình chính. Khối `x-images` chọn image cho từng service và các job dùng chung image đó. Mọi container tham gia network `dinnerdeserve_backend` và gọi nhau bằng tên service. Ví dụ Gateway gọi Booking tại `http://booking:3002`, Tracking tại `http://tracking:3004`.

| File | Cách sử dụng |
| --- | --- |
| `VERSION` | Phiên bản mặc định của bộ cài. Script ghi phiên bản này vào `.env` khi chạy setup. Có thể đặt `DINNER_IMAGE_VERSION` trong terminal để chọn một bản khác đã phát hành. |
| `compose.yaml` | Sửa service, tag image, DNS, healthcheck và job. Setup giữ nguyên file. |
| `settings.env` | Tạo từ `settings.env.example`. Điền URL Supabase của 6 service, 2 URL migrator, CA và cổng. |
| `services/<tên>.env` | Biến riêng của service bổ sung. Chỉ định qua `env_file` trong Compose. |
| `.env`, `runtime/` | Setup sinh lại cấu hình. Giữ runtime để dùng lại khóa JWT và mật khẩu đã sinh. |
| `certs/` | Lưu chứng chỉ CA riêng khi cần. Khai báo đường dẫn tương đối trong `settings.env`. |

Giữ URL thật, mật khẩu và khóa ngoài Git và image. Giữ cả `configure-supabase.mjs` và `supabase.mjs` khi sao chép bộ triển khai. Thư mục `../../generated/platform` dành cho quy trình chạy từ source riêng. Tránh chạy hai bộ cùng lúc nếu dùng chung cổng host.

## Khởi động

Lấy URI Direct hoặc Session pooler cổng 5432 từ Supabase Connect. URL-encode mật khẩu. Tracking và Notification cần login migrator riêng cùng project với login runtime. Chuẩn bị role và schema trước khi chạy. TLS kiểm tra chứng chỉ và hostname.

```powershell
if (-not (Test-Path settings.env)) { Copy-Item settings.env.example settings.env }
notepad settings.env
powershell -ExecutionPolicy Bypass -File .\run.ps1
```

Linux/macOS dùng `sh run.sh`. Lệnh mặc định kiểm tra cấu hình, tạo runtime, tải image còn thiếu, chạy migration và khởi động hệ thống. Dùng `-Action setup` để chỉ sinh cấu hình và kiểm tra Compose sau khi đổi settings. Dùng `-Action status`, `logs`, `pull` hoặc `stop` để quản lý stack. Lệnh pull yêu cầu các image có trên registry.

Web mở ở http://127.0.0.1:5174, Gateway ở http://127.0.0.1:8081, Mailpit ở http://127.0.0.1:8025 và RabbitMQ Management ở http://127.0.0.1:15672. Xem mật khẩu manager tự sinh trong `runtime/platform/settings.env`. Tài khoản có sẵn giữ nguyên mật khẩu và quyền. Setup không sao chép dữ liệu local lên Supabase hoặc seed bàn demo.

## Thanh toán SePay

Chỉ điền thông tin thật trong `settings.env` cạnh `run.ps1`. Trên máy có source, đây là `infrastructure/deploy/manager/settings.env`. Đặt `PAYMENT_ENABLED=true`, điền `PAYMENT_BANK_BIN`, `PAYMENT_BANK_NAME`, `PAYMENT_ACCOUNT_NUMBER`, `PAYMENT_ACCOUNT_NAME` và `SEPAY_WEBHOOK_SECRET` trùng khóa HMAC trên SePay (tối thiểu 32 ký tự). Giữ số 0 đầu của tài khoản. Kiểm tra tiền cọc và thời hạn trước khi bật.

Sau khi stack đã chạy, cập nhật riêng thanh toán và relay cục bộ bằng PowerShell.

```powershell
.\run.ps1 -Action setup
docker compose --profile sepay up -d --no-deps --wait payment gateway sepay-webhook-relay
Invoke-RestMethod http://127.0.0.1:8081/api/payments/policy
```

Relay tại `127.0.0.1:18090` chỉ nhận `POST /api/payments/webhooks/sepay`, chuyển nguyên body và hai header chữ ký tới `http://gateway:8080`. Gateway chuyển đến `http://payment:3006`. Payment kiểm tra timestamp và HMAC trước khi xử lý. Không công khai cổng 3006.

Khi cần nhận webhook qua Internet, dùng HTTPS reverse proxy tới relay hoặc bật tunnel thử nghiệm bên dưới. Lệnh này mở đường dẫn webhook ra Internet. Quick Tunnel có thể đổi hostname khi khởi động lại.

```powershell
docker compose --profile sepay-tunnel up -d --no-deps sepay-tunnel
docker compose --profile sepay-tunnel logs --tail 40 sepay-tunnel
```

Đặt URL tại SePay thành `https://<hostname>/api/payments/webhooks/sepay` với xác thực HMAC. Dừng tunnel thử nghiệm bằng `docker compose --profile sepay-tunnel stop sepay-tunnel`. Chạy `docker compose --profile sepay-tunnel stop` nếu muốn dừng cả stack lẫn relay và tunnel.

## Thêm service từ image có sẵn

Ví dụ giả định image Reviews nhận `DATABASE_URL` và lắng nghe trên `0.0.0.0:3007`. Thay tên image và các biến cho phù hợp với service thật.

1. Tạo `services/reviews.env` trong thư mục này. File được Git bỏ qua.

```dotenv
PORT=3007
DATABASE_URL='postgresql://USER:ENCODED_PASSWORD@HOST:5432/postgres?sslmode=verify-full'
```

2. Thêm đoạn sau bên trong `services` của `compose.yaml`. Anchor `*http-service` nối service vào network chung. Service nội bộ không cần publish cổng ra host.

```yaml
  reviews:
    <<: *http-service
    image: example/reviews:1.0.0
    env_file: ./services/reviews.env
```

3. Thêm `REVIEWS_SERVICE_URL: http://reviews:3007` vào `services.gateway.environment`. Trong repo `Api-gateway`, cập nhật cấu hình URL ở `src/config/env.ts`, ánh xạ đích ở `src/modules/proxy/proxy.service.ts`, route và phân quyền ở `src/modules/routing/routes.ts` cùng kiểu service tương ứng. Việc khai báo DNS riêng chưa tạo route.
4. Từ `deploy/manager`, build Gateway mới và cập nhật hai container trên stack đã chạy. Ví dụ dưới đây giả định image Reviews đã có sẵn và DB đã sẵn sàng.

```powershell
docker build -t tablebooking-gateway:reviews-v1 ../../../Api-gateway
$env:DINNER_GATEWAY_IMAGE = 'tablebooking-gateway:reviews-v1'
docker compose config --quiet
docker compose up -d --no-deps --no-build --wait reviews gateway
```

Biến môi trường trên chỉ áp dụng cho phiên PowerShell hiện tại. Để giữ tag lâu dài, chỉnh giá trị mặc định tại `x-images.gateway` trong Compose. Mỗi image có biến riêng dạng `DINNER_<TÊN>_IMAGE`. Nếu đổi image setup, đặt `DINNER_SETUP_IMAGE` trước khi chạy script để cả bước setup và job broker dùng cùng image.

Với service cần migration, CA, JWT hoặc RabbitMQ, khai báo thêm job, secret hay quyền broker theo yêu cầu của image. Script chỉ kiểm tra URI và sinh runtime tự động cho sáu service gốc.
