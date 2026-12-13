# Triển khai TableBooking bằng Docker Compose

**Khi cài từ Docker Hub, bạn chỉ cần chọn một image có tag bắt đầu bằng `setup-`.** Bộ cài cung cấp file Compose và mẫu cấu hình. Sau khi bạn điền thông tin kết nối, Docker Compose sẽ xác định và tải các image còn lại.

## Kiến trúc triển khai

```mermaid
flowchart LR
    Browser[Trình duyệt] --> Web
    subgraph backend [Docker network backend]
        Web --> Gateway[API Gateway]
        Gateway --> Services[Các service nghiệp vụ]
        Services <--> RabbitMQ
        Services -->|Email thử nghiệm| Mailpit
    end
    Services --> DB[(PostgreSQL trên Supabase)]
```

Docker Compose kết nối các container vào mạng `backend`. Gateway gọi từng service bằng tên trong Compose, ví dụ `http://booking:3002`. Các service trao đổi sự kiện qua RabbitMQ. Mailpit nhận email thử nghiệm.

| Thành phần | Vai trò khi triển khai |
| --- | --- |
| Image `setup` | Xuất bộ cài, kiểm tra cấu hình và tạo file môi trường cho từng service. |
| `compose.yaml` | Khai báo service, image, mạng, cổng và thứ tự khởi động. |
| `VERSION` | Chứa phiên bản mặc định đi kèm bộ cài. |
| `settings.env` | Chứa thông tin bạn điền cho môi trường đang triển khai. |

Nếu đã cài dự án, xem [cách chạy lại](#cách-chạy-lại) hoặc [cách cập nhật image](#cập-nhật-image).

## Trước khi cài

- Mở Docker Desktop và dùng Linux containers. Trên Linux có thể dùng Docker Engine kèm Docker Compose. Kiểm tra tag đã chọn hỗ trợ kiến trúc máy của bạn trên Docker Hub.
- Chuẩn bị các chuỗi kết nối PostgreSQL của nhóm và chứng chỉ CA nếu dự án Supabase yêu cầu. Xem danh sách ở bước 3.
- Mở **PowerShell** trên Windows hoặc **Terminal** trên Linux/macOS. Chạy hai lệnh sau để kiểm tra Docker.

```sh
docker version
docker compose version
```

Lệnh đầu cần hiển thị cả `Client` và `Server`. Nếu thiếu `Server`, đợi Docker khởi động xong rồi thử lại. Dùng Docker Compose v2 trở lên có hỗ trợ `--wait`.

## 1. Chọn và pull image bộ cài

Mở [danh sách tag trên Docker Hub](https://hub.docker.com/r/tientran05/dinnerdeserve/tags) và tìm `setup-`. Với image dạng `tientran05/dinnerdeserve:setup-<phiên-bản>`, hãy sao chép **phần sau dấu `:`**, bao gồm cả tiền tố `setup-`. Chọn bản phát hành của nhóm có kèm file `VERSION`.

> Nếu đã clone repo `infrastructure`, bỏ qua bước 1 và 2. Từ thư mục gốc repo, chạy `cd deploy/manager`. Nếu chưa có `settings.env`, sao chép `settings.env.example` thành `settings.env` rồi tiếp tục bước 3.

Tạo thư mục trống và nhập tag vừa sao chép khi được hỏi. Chọn một trong hai cách dưới đây và giữ nguyên cửa sổ terminal đến hết bước 2.

**Windows PowerShell**

```powershell
mkdir TableBooking
cd TableBooking
$SETUP_TAG = Read-Host 'Nhập tag bộ cài (setup-...)'
docker pull "tientran05/dinnerdeserve:${SETUP_TAG}"
```

**Linux hoặc macOS**

```sh
mkdir TableBooking
cd TableBooking
printf 'Nhập tag bộ cài (setup-...)\n'
read -r SETUP_TAG
docker pull "tientran05/dinnerdeserve:${SETUP_TAG}"
```

Sau khi pull, image nằm trong Docker. Thư mục `TableBooking` vẫn trống cho đến khi bạn chạy `init` ở bước 2.

## 2. Xuất file Compose và cấu hình mẫu

Đứng trong thư mục `TableBooking` vừa tạo và chạy lệnh sau trên một dòng.

```sh
docker run --rm --mount "type=bind,source=${PWD},target=/deploy" "tientran05/dinnerdeserve:${SETUP_TAG}" init
```

Kiểm tra thư mục đã có `compose.yaml`, `VERSION`, `settings.env`, `settings.env.example`, `run.ps1` và `run.sh`. Giữ các file hỗ trợ đi kèm. **Chạy mọi lệnh tiếp theo trong thư mục này.**

## 3. Điền thông tin trong `settings.env`

Trên Windows, chạy `notepad .\settings.env`. Trên Linux/macOS, mở file bằng trình soạn thảo bạn đang dùng.

### Kết nối Supabase

Điền các biến kết nối trong `settings.env` theo mẫu đi kèm bộ cài. Lấy URI PostgreSQL tại **Supabase → Connect** bằng Direct connection hoặc Session pooler cổng `5432`. Dùng đúng username và hostname được cấp. Mã hóa URL các ký tự đặc biệt trong mật khẩu.

| Service | URI chạy ứng dụng | URI chạy migration riêng |
| --- | --- | --- |
| Auth | `AUTH_DATABASE_URL` | — |
| Booking | `BOOKING_DATABASE_URL` | — |
| Operations | `OPERATIONS_DATABASE_URL` | — |
| Payment | `PAYMENT_DATABASE_URL` | — |
| Tracking | `TRACKING_DATABASE_URL` | `TRACKING_MIGRATION_DATABASE_URL` |
| Notification | `NOTIFICATION_DATABASE_URL` | `NOTIFICATION_MIGRATION_DATABASE_URL` |

Ví dụ dưới đây minh họa định dạng URI của Auth. Thay `USERNAME`, `PASSWORD` và `HOST` bằng thông tin trong Supabase.

```dotenv
AUTH_DATABASE_URL=postgresql://USERNAME:PASSWORD@HOST:5432/postgres
```

- Với Tracking và Notification, mỗi cặp URI dùng hai tài khoản khác nhau trên cùng database, cùng host và cổng. Tài khoản migration cần quyền tạo hoặc cập nhật schema.
- Nếu dùng CA riêng, tạo thư mục `certs` bên cạnh `settings.env`, chép chứng chỉ vào đó và điền đường dẫn tương ứng, ví dụ `AUTH_DB_SSL_CA_PATH=certs/auth-ca.crt`.

### Tài khoản quản lý và thanh toán

- Đặt email ở `BOOTSTRAP_MANAGER_EMAIL`. Để trống `BOOTSTRAP_MANAGER_PASSWORD` nếu muốn bộ cài tạo mật khẩu lần đầu.
- Giữ `PAYMENT_ENABLED=false` nếu chưa cấu hình [webhook SePay](deploy/manager/README.md#thanh-toán-sepay). Service Payment vẫn cần kết nối database.

Lưu và đóng file. Giữ riêng `settings.env`, `.env`, `certs/` và `runtime/` vì chúng có thể chứa mật khẩu, chứng chỉ hoặc khóa.

## 4. Tạo cấu hình trước khi pull các service

Chọn **một** lệnh theo hệ điều hành.

**Windows PowerShell**

```powershell
powershell -ExecutionPolicy Bypass -File .\run.ps1 -Action setup
```

**Linux hoặc macOS**

```sh
sh run.sh setup
```

Bước này kiểm tra định dạng cấu hình, tạo khóa JWT, mật khẩu RabbitMQ và các file riêng của service trong `runtime/`. Script lấy phiên bản từ `VERSION` và ghi vào `.env` để Compose chọn đúng image. Nếu setup báo lỗi, sửa `settings.env` rồi chạy lại bước này trước khi tiếp tục.

## 5. Kiểm tra danh sách image và pull

Xem chính xác tên image và tag mà bộ cài trên máy sẽ sử dụng.

```sh
docker compose config --images
```

Danh sách bao gồm Web, Gateway, các service nghiệp vụ, RabbitMQ, Mailpit và image setup dùng cho khởi tạo. Một số tác vụ migration dùng chung image với service nên bạn có thể thấy tên lặp lại. Dự án dùng Supabase nên không cần pull PostgreSQL riêng.

Tải toàn bộ image trong cấu hình bằng một lệnh.

```sh
docker compose pull
```

## 6. Khởi động dự án

Kiểm tra lại các URI trước khi chạy lần đầu vì bước này sẽ **chạy migration trên database đã khai báo**. Compose tạo network `dinnerdeserve_backend`, khởi tạo tài khoản quản lý và đợi các service sẵn sàng. Tùy chọn `--parallel 1` giúp bạn theo dõi từng bước khởi động.

```sh
docker compose --parallel 1 up -d --no-build --wait --wait-timeout 240
docker compose ps -a
```

Kiểm tra các service chạy thường trực có trạng thái `healthy`. Các tác vụ khởi tạo và migration kết thúc với `Exited (0)` là bình thường.

## 7. Mở website và đăng nhập

| Mục đích | Địa chỉ mặc định |
| --- | --- |
| Sử dụng TableBooking | [http://localhost:5174](http://localhost:5174) |
| Kiểm tra API Gateway | [http://localhost:8081/health/ready](http://localhost:8081/health/ready) |
| Xem email trong Mailpit | [http://localhost:8025](http://localhost:8025) |
| Quản lý RabbitMQ | [http://localhost:15672](http://localhost:15672) |

Đăng nhập bằng email đã điền ở bước 3. Nếu bộ cài vừa tạo tài khoản và tự sinh mật khẩu, xem `BOOTSTRAP_MANAGER_PASSWORD` trong `runtime/platform/settings.env`. Tài khoản đã tồn tại giữ mật khẩu cũ.

Với database trống, đăng nhập trang quản lý để tạo nhà hàng, khu vực, ca phục vụ và bàn trước khi thử đặt chỗ.

## Cách chạy lại

Mở Docker và quay lại thư mục có `compose.yaml`. Giữ nguyên `runtime/` để dùng lại khóa và mật khẩu đã tạo.

| Tình huống | Thao tác |
| --- | --- |
| Dừng dự án và giữ dữ liệu | `docker compose stop` |
| Chạy lại với cấu hình cũ | Chạy hai lệnh ở bước 6. |
| Đã sửa `settings.env` | Chạy lại bước 4 rồi bước 6. |
| Service báo `unhealthy` hoặc job báo `Exited (1)` | Chạy `docker compose ps -a` để tìm tên service, sau đó xem log, ví dụ `docker compose logs --tail=80 booking`. |
| Compose báo `Run setup first` hoặc thiếu file trong `runtime/` | Kiểm tra thư mục hiện tại rồi chạy lại bước 4. |

## Cập nhật image

Khi nhóm đẩy image mới lên Hub, máy đang chạy vẫn dùng cấu hình hiện tại. `docker compose pull` tải các tag đã chọn. Chạy `up` để áp dụng image vừa tải.

| Trường hợp | Cách cập nhật |
| --- | --- |
| Nhóm cập nhật image và giữ nguyên tag | Chạy lại bước 5 và 6. |
| Nhóm phát hành đồng bộ các image với phiên bản mới, cấu hình giữ nguyên | Ghi phần phiên bản của tag mới vào file `VERSION`, bỏ tiền tố `setup-`. Chạy lại bước 4 đến 6. |
| Chỉ một service đổi tag | Đặt image riêng cho service đó như ví dụ bên dưới. Giữ nguyên `VERSION` của các service khác. |
| Bản phát hành thêm service hoặc thay đổi cấu hình | Lấy bộ cài mới vào thư mục trống theo bước 1 và 2. Đối chiếu Compose, script và mẫu ENV trước khi cập nhật thư mục đang dùng. Giữ lại `settings.env`, `certs/` và `runtime/`. Lệnh `init` giữ nguyên các file đã tồn tại. |

Ví dụ khi chỉ Gateway có tag mới, dùng PowerShell trong thư mục triển khai. Nhập tên image đầy đủ theo dạng `tientran05/dinnerdeserve:gateway-<phiên-bản>`.

```powershell
$env:DINNER_GATEWAY_IMAGE = Read-Host 'Nhập tên image Gateway kèm tag'
docker compose config --images
docker compose pull gateway
docker compose up -d --no-deps --no-build --wait gateway
```

Biến trên chỉ có hiệu lực trong phiên PowerShell hiện tại. Để giữ lựa chọn cho các lần sau, cập nhật giá trị mặc định trong `x-images.gateway` của `compose.yaml`. Khi cần thêm service, xem [hướng dẫn khai báo service và kết nối Gateway](deploy/manager/README.md#thêm-service-từ-image-có-sẵn).
