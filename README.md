# DinnerDeserve Infrastructure

Thư mục này chứa bộ chạy toàn hệ thống từ Docker Hub dành cho manager, cùng các công cụ phát triển từ source và quản lý RabbitMQ. Người mới dùng quy trình manager bên dưới; không cần source các service, Node.js hoặc tự build image.

## Người mới cần gì để chạy dự án?

| Cần chuẩn bị | Chi tiết |
| --- | --- |
| Docker | Docker Desktop/Engine có Compose v2 và lệnh `up --wait`. Trên Windows, bật Linux containers. Bản image hiện tại dành cho Linux `amd64`. |
| Bộ cấu hình manager | Thư mục [manager/](manager/), hoặc giải nén `dinnerdeserve-manager-20261212.1.zip` do người phát hành cung cấp. |
| 6 URL PostgreSQL Supabase và 2 URI migrator | Sáu service dùng Supabase; Tracking và Notification có login migrator riêng. Mỗi URI chứa username, password và database. |
| Chứng chỉ CA của database | Nhận file CA từ người phụ trách hoặc tải trong Supabase Database Settings nếu project cần CA riêng. Môi trường hiện tại đã cấu hình CA để xác minh TLS. |

Các image được kéo từ [tientran05/dinnerdeserve trên Docker Hub](https://hub.docker.com/r/tientran05/dinnerdeserve/tags), với tag dạng `auth-20261212.1`, `operations-20261212.1`, `web-20261212.1` và tương tự cho các thành phần còn lại.

### 1. Lấy bộ cấu hình

Nếu đã có repository này, mở PowerShell tại `infrastructure` rồi chuyển vào:

```powershell
cd manager
```

Nếu nhận file ZIP, giải nén rồi mở PowerShell ngay trong thư mục chứa `compose.yaml`, `run.ps1` và `settings.env.example`.

Cũng có thể lấy bộ cấu hình trực tiếp từ image. Tạo một thư mục trống, mở PowerShell trong đó rồi chạy:

```powershell
docker run --rm --mount "type=bind,source=${PWD},target=/deploy" tientran05/dinnerdeserve:setup-20261212.1 init
```

### 2. Điền các URL Supabase

Chạy từ thư mục bộ manager:

```powershell
if (-not (Test-Path settings.env)) {
    Copy-Item settings.env.example settings.env
}
notepad settings.env
```

Điền sáu URI service và hai URI migrator bằng URL PostgreSQL thật của nhóm:

```dotenv
AUTH_DATABASE_URL=postgresql://USERNAME:PASSWORD@HOST:5432/postgres
OPERATIONS_DATABASE_URL=postgresql://USERNAME:PASSWORD@HOST:5432/postgres
BOOKING_DATABASE_URL=postgresql://USERNAME:PASSWORD@HOST:5432/postgres
PAYMENT_DATABASE_URL=postgresql://USERNAME:PASSWORD@HOST:5432/postgres
TRACKING_DATABASE_URL=postgresql://APP_USERNAME:PASSWORD@TRACKING_HOST:5432/postgres
TRACKING_MIGRATION_DATABASE_URL=postgresql://MIGRATOR_USERNAME:PASSWORD@TRACKING_HOST:5432/postgres
NOTIFICATION_DATABASE_URL=postgresql://APP_USERNAME:PASSWORD@NOTIFICATION_HOST:5432/postgres
NOTIFICATION_MIGRATION_DATABASE_URL=postgresql://MIGRATOR_USERNAME:PASSWORD@NOTIFICATION_HOST:5432/postgres
```

Lấy đúng URI trong **Supabase → Connect → Session pooler (5432)** hoặc Direct connection. Copy cả username và hostname từ Supabase, thay password và URL-encode các ký tự đặc biệt trong password. Không dùng URL dạng `https://xxx.supabase.co`, API key hoặc Transaction pooler cổng `6543`. Mỗi service có thể trỏ tới project Supabase riêng của thành viên phụ trách.

### 3. Đặt chứng chỉ CA

Đặt các file certificate nhận được vào thư mục `certs/` bên cạnh `settings.env`, rồi điền đường dẫn tương ứng, ví dụ:

```dotenv
AUTH_DB_SSL_CA_PATH=certs/auth-ca.crt
OPERATIONS_DB_SSL_CA_PATH=certs/operations-ca.crt
BOOKING_DB_SSL_CA_PATH=certs/booking-ca.crt
PAYMENT_DB_SSL_CA_PATH=certs/payment-ca.crt
TRACKING_DB_SSL_CA_PATH=certs/tracking-ca.crt
NOTIFICATION_DB_SSL_CA_PATH=certs/notification-ca.crt
```

Nếu các project dùng cùng một CA thì có thể trỏ cả sáu biến tới cùng một file. Nếu để trống, setup dùng gói CA mặc định; project dùng CA riêng cần cung cấp đúng certificate. Kết nối database luôn xác minh TLS.

### 4. Khởi động toàn bộ hệ thống

Windows PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File .\run.ps1
```

Linux/macOS, từ thư mục bộ manager:

```sh
sh run.sh
```

Script tự sinh cấu hình, mật khẩu RabbitMQ và khóa JWT; kéo image từ Hub; tạo network `dinnerdeserve_backend`; chạy migration và khởi tạo tài khoản quản lý trước khi khởi động các service. Thiếu URI service hoặc migrator sẽ dừng setup, không tự chuyển service đó sang database local. Các bảng và tài khoản đã có được giữ nguyên; bộ manager không tự seed bàn demo vào Supabase.

Auth, Operations, Booking, Payment, Tracking và Notification đều dùng **Supabase đã cấu hình**. Bộ chạy chính và manager không tạo PostgreSQL local. RabbitMQ và Mailpit vẫn chạy bằng container. Booking dùng cổng HTTP nội bộ `3002`, Tracking dùng `3004`.

### 5. Truy cập và đăng nhập

| Thành phần | Địa chỉ mặc định |
| --- | --- |
| Website | http://127.0.0.1:5174 |
| API Gateway | http://127.0.0.1:8081 |
| Email thử nghiệm trong Mailpit | http://127.0.0.1:8025 |
| RabbitMQ Management | http://127.0.0.1:15672 |

Email manager lấy từ `BOOTSTRAP_MANAGER_EMAIL` trong `settings.env`. Nếu để trống `BOOTSTRAP_MANAGER_PASSWORD`, setup sinh mật khẩu một lần và lưu tại `runtime/platform/settings.env`. Tài khoản manager đã tồn tại giữ nguyên mật khẩu hiện có. Khách hàng có thể tự đăng ký trên website.

### Những lần chạy sau

Từ thư mục bộ manager:

```powershell
docker compose up -d --no-build --wait
docker compose ps -a
docker compose logs --tail=80
# Dừng, giữ dữ liệu:
docker compose stop
```

Nếu đổi URL, CA hoặc cổng, sửa `settings.env` rồi chạy lại `run.ps1`/`run.sh` để sinh cấu hình mới.

**Chỉ chỉnh `manager/settings.env`; setup không ghi đè file này.** Giữ `manager/runtime/` để bảo toàn khóa và mật khẩu đã sinh. `infrastructure/generated/` phục vụ build/phát hành và công cụ source cũ, không phải nơi cấu hình manager. Bộ ZIP và image không chứa URL hay mật khẩu Supabase thật. Xem thêm [hướng dẫn manager](manager/README.md).

## Công cụ phát triển từ source và RabbitMQ

Broker dùng chung cho Booking, Operations, Payment, Tracking và Notification theo hợp đồng V2. Có thể chạy độc lập hoặc chạy web-client, sáu domain service và API Gateway và Mailpit từ các repository cạnh nhau bằng [hướng dẫn tích hợp toàn hệ thống](./PLATFORM.md).

Để chạy các service và web-client đã pull: điền URI Supabase của sáu service theo [ENVIRONMENT.md](ENVIRONMENT.md), chạy `npm run platform:up` và kiểm tra bằng `npm run platform:check`. Web tại `http://127.0.0.1:5174`, Gateway tại `http://127.0.0.1:8081`. Bộ Compose chính dùng toàn bộ database Supabase và chạy migration trước service; chỉ chạy `platform:smoke` với các project kiểm thử riêng.

## Khởi động RabbitMQ riêng

Yêu cầu Docker Engine/Desktop + Compose v2 có lệnh `wait`, Node.js 22.19+. Chạy từ thư mục này:

```powershell
npm run up
npm run check
```

`npm run up` tự tạo `.env` từ [.env.example](./.env.example) nếu chưa có, sinh mật khẩu ngẫu nhiên độc lập cho 5 tài khoản, giữ nguyên credentials đã cấu hình, khởi động broker rồi **đợi bootstrap kết thúc thành công**. Các file kết nối của service được ghi vào [generated/](./generated/) và được Git bỏ qua. Không cần cài dependencies npm để khởi động broker; `npm ci` chỉ cần cho bộ test AMQP.

- Management UI: `http://127.0.0.1:15672`; dùng `RABBITMQ_ADMIN_USER` / `RABBITMQ_ADMIN_PASSWORD` trong `.env`.
- AMQP từ host: `127.0.0.1:5672`; vhost mặc định `restaurant`.
- Container trong network `restaurant-backend`: `rabbitmq:5672`.
- Cổng AMQP/management của overlay dev chỉ bind localhost. [compose.yaml](./compose.yaml) gốc không publish cổng nào; [compose.dev.yaml](./compose.dev.yaml) bổ sung truy cập local.
- Broker dùng named volume, hostname/nodename cố định, healthcheck trạng thái/alarms, tự restart và giới hạn dung lượng Docker logs. Image RabbitMQ 4.4.0 và image bootstrap Node được pin digest đã kiểm tra.

Có thể sửa port, vhost, network và tên tài khoản trong `.env` trước khi chạy. Khi đổi port cần bảo đảm không trùng service khác. Mỗi lần chạy setup/up tạo lại file kết nối theo cấu hình hiện tại.

## Bootstrap và topology

[rabbitmq/topology.json](./rabbitmq/topology.json) là cấu hình khai báo. Job `rabbitmq-init` đợi broker healthy, import topology, tạo/cập nhật tài khoản service, gán resource/topic permissions và kiểm tra kết quả. Chạy lại không purge hoặc xóa queue/message. Khi phát hiện khác biệt thuộc tính cố định của resource hiện có, job dừng và báo tên resource; cần migration có kiểm soát thay vì reset volume.

| Exchange | Loại | Thuộc tính |
| --- | --- | --- |
| `restaurant.events` | topic | durable |
| `restaurant.retry` | direct | durable |
| `restaurant.dlx` | direct | durable |

| Queue chính | Routing keys từ `restaurant.events` |
| --- | --- |
| `operations.requests.q` | `booking.requested.v1`, `booking.cancel-requested.v1`, `payment.deposit-updated.v1` |
| `booking.lifecycle.q` | `booking.state-changed.v1`, `booking.cancellation-rejected.v1` |
| `payment.lifecycle.q` | `booking.requested.v1`, `booking.state-changed.v1` |
| `tracking.lifecycle.q` | `booking.state-changed.v1` |
| `notification.lifecycle.q` | `booking.state-changed.v1` |

Mỗi queue chính có hai queue đi kèm: `<queue>.retry` và `<queue>.dlq`; tổng cộng **15 queue durable classic và 19 binding**. Queue được provision ngay cả khi consumer chưa chạy, nên Tracking và Notification giữ các bản sao riêng và tích backlog độc lập.

- Main queue có `x-dead-letter-exchange=restaurant.dlx`, routing key bằng tên queue chính.
- Retry queue bind `restaurant.retry` với routing key bằng tên queue chính. TTL **5000 ms**, dead-letter qua default exchange `""` trở lại đúng queue chính.
- DLQ bind `restaurant.dlx` với routing key bằng tên queue chính, không tự hết hạn.
- Consumer đếm retry hữu hạn và republish bằng publisher confirm. Booking dùng `x-booking-retry-count`, Operations dùng `x-operations-retries`, Tracking/Notification dùng `x-retry-count`; mode shared tối đa 3 lần cách 5 giây rồi DLQ.
- Các service phải khai báo đúng exchange type, durable, queue arguments và TTL này. Không đổi riêng TTL phía service nếu topology chung chưa được migration.

Producer cần persistent messages, mandatory routing và publisher confirms; consumer cần inbox/transaction cùng thay đổi nghiệp vụ, ACK sau commit. Infrastructure cung cấp transport, queue/retry/DLQ; việc chống trùng, chống lùi version và quyết định booking vẫn thuộc các service. Queue classic trên một broker là mô hình cho đồ án, chưa có HA; không cam kết exactly-once hoặc ordering toàn hệ thống.

## Tài khoản và kết nối service

| Role | Quyền publish domain event | Queue được consume |
| --- | --- | --- |
| Booking | requested, cancel-requested | `booking.lifecycle.q` |
| Operations | state-changed, cancellation-rejected | `operations.requests.q` |
| Payment | deposit-updated | `payment.lifecycle.q` |
| Tracking | Không publish domain event | `tracking.lifecycle.q` |
| Notification | Không publish domain event | `notification.lifecycle.q` |

Mỗi role có mật khẩu riêng, quyền quản lý/read queue của chính mình, khai báo các exchange chung và publish retry/DLQ. Topic permissions giới hạn routing key của `restaurant.events`; không cấp publish qua default exchange để tránh gửi thẳng vào queue của service khác. Chỉ tài khoản admin có quyền quản trị Management UI. Auth không cần tài khoản RabbitMQ cho MVP.

Sau `npm run setup`/`npm run up`, mỗi role có hai file credentials riêng:

```text
generated/booking.host.env
generated/booking.docker.env
generated/operations.host.env
generated/operations.docker.env
generated/tracking.host.env
generated/tracking.docker.env
generated/notification.host.env
generated/notification.docker.env
generated/payment.host.env
generated/payment.docker.env
```

Các file chứa `RABBITMQ_URL` đã encode username/password/vhost, `RABBIT_RETRY_DELAY_MS=5000` và tên network. Chỉ phân phối file của đúng service qua kênh quản lý secrets của nhóm. File `.env`, thư mục generated và node_modules được Git ignore; setup không in mật khẩu/URL có credentials.

Booking hiện có thể kết nối ngay; xem [hướng dẫn Booking dùng broker chung](../booking-service/README.md#broker-dùng-chung-từ-infrastructure). Với service Docker mới, gán `env_file` tới file `*.docker.env` của service và tham gia external network:

```yaml
services:
  operations:
    # image/build của Operations do service owner cung cấp
    env_file: ./generated/operations.docker.env
    networks: [backend]
networks:
  backend:
    external: true
    name: restaurant-backend
```

Nếu đặt tất cả service trong cùng Compose, dùng `depends_on: rabbitmq-init: {condition: service_completed_successfully}` trước khi nhận traffic. `depends_on` không thay thế reconnect trong service. Nếu dùng Compose project riêng, khởi động infrastructure bằng `npm run up` trước, rồi mới khởi động service.

## Vận hành

```powershell
# Kiểm tra cả topology, không chỉ process broker
npm run check
docker compose -f compose.yaml -f compose.dev.yaml ps -a
docker compose -f compose.yaml -f compose.dev.yaml logs --tail=100 rabbitmq rabbitmq-init

# Dừng, giữ nguyên volume và backlog
docker compose -f compose.yaml -f compose.dev.yaml stop

# Khởi động lại và áp dụng cấu hình idempotently
npm run up
```

Mật khẩu/tên admin từ `RABBITMQ_DEFAULT_*` chỉ seed khi volume mới. Đổi admin password trong `.env` không tự đổi password đã lưu trong broker: cập nhật qua Management UI với tài khoản hiện tại rồi đồng bộ `.env`. Đổi mật khẩu service trong `.env` và chạy lại `npm run up` để áp dụng; restart/reconnect service sau khi nhận file credentials mới. Không xóa volume để xử lý lỗi đăng nhập.

DLQ giữ nguyên payload/eventId để người vận hành điều tra. Sau khi sửa nguyên nhân, replay có kiểm soát về đúng queue của consumer và giữ nguyên `eventId` trong JSON để inbox chống trùng; chưa cung cấp công cụ replay tự động. Definitions import là additive, không tự xóa resource/user cũ khi đổi tên cấu hình. Việc xóa queue/user hoặc đổi queue type cần xem backlog và migration riêng.

## Kiểm tra

```powershell
npm ci
npm test
npm run up
npm run check
npm run test:integration
```

Unit tests kiểm tra setup giữ nguyên secrets, validate cấu hình, encode URL, topology, quyền và từ chối resource không tương thích. Integration tests dùng broker thật, tạo vhost/user tạm và dọn sau test; không purge queue ứng dụng. Kiểm tra publish/consume bằng account đúng role, fanout, consumer offline, mandatory return, access denied, retry TTL, DLQ và `x-death` headers.

Kiểm tra persistence riêng bằng lệnh sau; **lệnh này restart broker của Compose project này**, làm gián đoạn ngắn các service đang kết nối:

```powershell
npm run test:restart
```

Test gửi message persistent vào vhost riêng, restart broker, rồi kiểm tra message, queue và credentials vẫn tồn tại, không chạy bootstrap lại giữa hai bước. `platform:smoke` kiểm tra đủ sáu backend qua web-client, lịch sử Tracking, thông báo/preference và email thật trong Mailpit; chưa triển khai lên VPS.

Tham chiếu triển khai: [RabbitMQ definitions](https://www.rabbitmq.com/docs/definitions), [resource và topic permissions](https://www.rabbitmq.com/docs/access-control).

## Payment deposits

Platform bao gồm `payment-service` (cổng nội bộ 3006, database/payment broker account riêng). Chạy `npm run platform:setup` để bổ sung cấu hình, database và permissions hiện hữu. `generated/platform/settings.env` mặc định `PAYMENT_ENABLED=false`; thêm bank BIN/name, account/holder, SePay HMAC secret, đơn giá và TTL theo [hướng dẫn Payment](../payment-service/README.md), rồi setup/up lại. Không tự bật thu tiền thật. Webhook SePay cần HTTPS ingress công khai. Consumer/payment topology được provision trước khi Booking phát yêu cầu mới.

`platform:smoke` hiện yêu cầu môi trường thanh toán giả lập riêng: `PAYMENT_ENABLED=true`, `PAYMENT_BANK_NAME=Sandbox` cùng bank BIN/tài khoản thử và secret riêng trong settings; chạy setup/up lại rồi đặt `PLATFORM_PAYMENT_SMOKE=true` khi gọi smoke. Script gửi callback HMAC giả lập, kiểm tra chặn confirm trước cọc và xử lý webhook lặp. Guard từ chối dùng ngân hàng live; không chạy trên dữ liệu thu tiền thật.

## Kiểm thử luồng cọc trong stack riêng

```powershell
npm run payment-test:up
npm run payment-test:run
npm run payment-test:stop
```

Stack có project/network/volumes `restaurant-payment-e2e` riêng, Web `http://127.0.0.1:15179`, Gateway `18089`, PostgreSQL `15549`, Mailpit `18029`. Cấu hình/secret thử được tạo trong `generated/payment-e2e/` (gitignored). Không bật thu tiền trên stack local chính; tài khoản thử là Sandbox, chỉ giả lập callback HMAC. Rate limit được nâng riêng trong stack test để nhiều kịch bản/polling không làm dừng test bằng 429; cấu hình runtime mặc định giữ nguyên.

Lệnh `run` kiểm tra 11 nhóm: Auth/phân quyền, QR/giá/ownership/idempotency, chữ ký giả, webhook đồng thời/trùng, xác nhận/phân bàn/Tracking/email, hủy và yêu cầu hoàn, tiền thiếu/chia nhiều lần, tiền thừa/sai tài khoản/tiền ra, hết hạn/chuyển muộn, Notification SIGKILL/phục hồi backlog, và mất RabbitMQ/phục hồi outbox. Trường hợp hết hạn rút ngắn deadline của đúng booking thử trong database riêng; worker/event/HTTP vẫn chạy thật. Báo cáo JSON tại [payment-flow-test](reports/payment-flow-test.json). `stop` dừng các container test và giữ dữ liệu để xem lại; không dừng các stack khác.

## Shared contracts và demo SePay

Năm service RabbitMQ sử dụng `@tablebooking/contracts` 1.0.0, phân phối trong `vendor/` từng repo và khóa checksum bằng lockfile. Docker build không cần mount thư mục shared-contracts hoặc cấp GitHub token. Xem [ranh giới service](./MICROSERVICES.md) và [hướng dẫn SePay/tunnel cho máy mới](./SEPAY-LOCAL-TESTING.md).

Bộ `npm run payment-test:run` có fault injection SIGKILL Notification trên stack `restaurant-payment-e2e`, kiểm tra booking/payment/confirmation/tracking vẫn hoạt động và queue được xử lý sau restart. Chỉ chạy sau `npm run payment-test:up`; kết quả tại `reports/payment-flow-test.json`. Không chạy test này trên stack nhận tiền thật.

## Cấu hình env đầy đủ

Xem [ENVIRONMENT.md](./ENVIRONMENT.md) và [template settings](./config/platform.settings.env.example). Setup sinh riêng mật khẩu và toàn bộ env cho từng service; env thực tế không được commit.
