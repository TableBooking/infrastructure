# Chạy TableBooking bằng Docker

Bạn cần Docker Desktop hoặc Docker Engine với Compose v2 hỗ trợ `up --wait`. Các image trên [Docker Hub](https://hub.docker.com/r/tientran05/dinnerdeserve/tags) dùng Linux `amd64`. Trên Windows, mở Docker Desktop và chọn Linux containers.

## 1. Lấy bộ cài

**Nếu chỉ dùng Docker Hub**, mở PowerShell hoặc terminal trong một thư mục trống và chạy lệnh sau. Docker tự tải bộ cài, sau đó tạo `compose.yaml`, `settings.env` và các script khởi động.

```sh
docker run --rm --mount "type=bind,source=${PWD},target=/deploy" tientran05/dinnerdeserve:setup-v1.0 init
```

**Nếu đã có repo `infrastructure`**, mở terminal tại thư mục gốc của repo và chạy `cd deploy/manager`. Nếu chưa có `settings.env`, sao chép `settings.env.example` thành `settings.env`.

Thực hiện các bước tiếp theo trong thư mục có `compose.yaml` và `settings.env`.

## 2. Điền `settings.env`

Lấy chuỗi kết nối PostgreSQL trong **Supabase → Connect**. Chọn Direct hoặc Session pooler cổng `5432`. Điền đúng username, hostname và mật khẩu đã mã hóa URL. Giữ nguyên các dòng cấu hình khác trong file mẫu.

| Service | Biến cần điền |
| --- | --- |
| Auth | `AUTH_DATABASE_URL` |
| Booking | `BOOKING_DATABASE_URL` |
| Operations | `OPERATIONS_DATABASE_URL` |
| Payment | `PAYMENT_DATABASE_URL` |
| Tracking | `TRACKING_DATABASE_URL` và `TRACKING_MIGRATION_DATABASE_URL` |
| Notification | `NOTIFICATION_DATABASE_URL` và `NOTIFICATION_MIGRATION_DATABASE_URL` |

- Chuẩn bị đủ **8 URI** và cấp quyền database trước khi chạy. Với Tracking và Notification, tài khoản migration phải khác tài khoản ứng dụng và cùng kết nối tới database của service tương ứng.
- Nếu Supabase yêu cầu CA riêng, đặt chứng chỉ trong `certs/` rồi điền đường dẫn tương đối, ví dụ `AUTH_DB_SSL_CA_PATH=certs/auth-ca.crt`.
- Giữ `PAYMENT_ENABLED=false` nếu chưa dùng [thanh toán SePay](deploy/manager/README.md#thanh-toán-sepay). Payment vẫn cần URI database.
- Đặt email quản lý tại `BOOTSTRAP_MANAGER_EMAIL`. Để trống `BOOTSTRAP_MANAGER_PASSWORD` để hệ thống tạo mật khẩu lần đầu.

Giữ riêng `settings.env`, `.env`, `certs/` và `runtime/`. Không đưa các file chứa mật khẩu hoặc khóa lên Git.

## 3. Khởi động

Chọn lệnh theo hệ điều hành. Script tải các image còn thiếu, tạo network, chạy migration trên các database vừa cấu hình và đợi các service sẵn sàng.

**Windows PowerShell**

```powershell
powershell -ExecutionPolicy Bypass -File .\run.ps1
```

**Linux hoặc macOS**

```sh
sh run.sh
```

## 4. Kiểm tra và đăng nhập

Chạy `docker compose ps -a` để xem trạng thái. Các service chạy thường trực cần đạt `healthy`. Các job migration và khởi tạo hoàn tất với `Exited (0)` là bình thường.

| Mục đích | Địa chỉ mặc định |
| --- | --- |
| Mở website | [localhost:5174](http://localhost:5174) |
| Kiểm tra Gateway | [localhost:8081/health/ready](http://localhost:8081/health/ready) |
| Xem email thử nghiệm | [localhost:8025](http://localhost:8025) |
| Mở RabbitMQ Management | [localhost:15672](http://localhost:15672) |

Nếu vừa tạo tài khoản quản lý, đăng nhập bằng email ở bước 2 và mật khẩu đã đặt hoặc được sinh trong `runtime/platform/settings.env`. Tài khoản đã tồn tại giữ mật khẩu cũ. Với database trống, tạo nhà hàng, khu vực, ca và bàn trong giao diện quản lý.

## 5. Dừng và chạy lại

- Xem log khi gặp lỗi bằng `docker compose logs --tail=80`.
- Dừng và giữ dữ liệu bằng `docker compose stop`.
- Chạy lại bằng `docker compose up -d --no-build --wait`.
- Khi đổi URL database, chứng chỉ, cổng hoặc cấu hình SePay, sửa `settings.env` và chạy lại bước 3. Giữ thư mục `runtime/` để dùng lại các khóa và mật khẩu đã tạo.
