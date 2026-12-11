# Hướng dẫn test TableBooking bằng tài khoản SePay riêng và tunnel trên máy

Cập nhật: 05/12/2026. Các lệnh dưới đây dành cho Windows PowerShell, Node.js 24 và Docker Desktop. Mỗi người test chạy một bộ backend/database trên máy mình, liên kết tài khoản ngân hàng của mình và tạo webhook riêng.

## 1. Luồng hoạt động

```text
Khách chuyển khoản theo QR trên web
  → ngân hàng đã liên kết SePay
  → SePay gửi POST tới URL HTTPS của tunnel
  → relay trên máy :18090 (chỉ cho phép đường dẫn webhook)
  → API Gateway :8081
  → Payment service :3006 trong Docker
  → lưu giao dịch/tiền cọc + phát event qua RabbitMQ
  → Operations cập nhật thông tin cọc
```

Web chạy tại `http://localhost:5174`. Tunnel này chỉ nhận webhook, không mở toàn bộ trang web ra Internet.

`localhost` trong màn hình SePay không trỏ tới máy bạn: request phát sinh từ server SePay. Vì vậy URL điền vào SePay phải là URL HTTPS do tunnel cấp. Máy, Docker, relay và tunnel phải còn chạy, có mạng và không ngủ trong thời gian test.

## 2. Chuẩn bị source và công cụ

Cài Git for Windows, Node.js **24.15 trở lên thuộc nhánh 24**, Docker Desktop và bật Docker Engine. Git for Windows có OpenSSL mà bộ setup dùng để tạo chứng chỉ local.

Kiểm tra:

```powershell
git --version
node --version
docker version
docker compose version
```

Đặt các repo của nhóm cạnh nhau, đúng tên:

```text
TableBooking/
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

Clone các repo tương ứng của tổ chức `TableBooking` trên GitHub, hoặc dùng bản source test đã bàn giao. Nếu đã clone, cập nhật nhánh được nhóm chỉ định bằng `git pull --ff-only` trong từng repo. Lưu thay đổi của bạn trước khi pull; không reset dữ liệu để xử lý xung đột.

**Lưu ý phiên bản:** backend phải có route `/api/payments/webhooks/sepay`, hỗ trợ HMAC, probe SePay `id=0`, và tiền tố `SEVQR` cho VietinBank. Repo shared-contracts riêng không chứa toàn bộ backend hoặc FE. Nếu clone nhánh cũ chưa có các thay đổi này, cần lấy đúng bản source/patch bàn giao; clone shared-contracts không tự nâng cấp các service.

Nếu service đã tích hợp contract chung, giữ file `vendor/tablebooking-contracts-1.0.0.tgz` cùng lockfile; Docker sẽ cài được package mà không cần token GitHub bên trong image.

## 3. Tạo cấu hình local trước khi khởi động

Mở PowerShell ở `TableBooking/infrastructure`:

```powershell
npm run platform:setup
```

Setup tạo các file riêng trên máy, bao gồm:

- `.env`: tài khoản RabbitMQ của máy này.
- `generated/platform/settings.env`: cấu hình nguồn cho bộ demo.
- `generated/platform/payment.env`: cấu hình Payment được sinh từ settings.
- Key Auth và chứng chỉ database local nếu chưa có.

Chỉ sửa **`generated/platform/settings.env`** khi chạy theo bộ platform. Không điền secret vào `.env.example`. Không sửa riêng `generated/platform/payment.env`: lần setup sau sẽ sinh lại và ghi đè thay đổi đó.

Bộ platform dùng Supabase PostgreSQL cho Booking và Payment; điền `BOOKING_DATABASE_URL`/`PAYMENT_DATABASE_URL` theo [ENVIRONMENT.md](ENVIRONMENT.md). Các service còn lại vẫn dùng PostgreSQL local. Stack `payment-test:up` dùng database local độc lập cho callback giả lập. Không chép DATABASE_URL hoặc mật khẩu database của người khác vào cấu hình của mình.

## 4. Tạo tài khoản SePay và liên kết ngân hàng

Đăng ký/đăng nhập tại [SePay](https://my.sepay.vn/). Với luồng đang dùng, chọn nhu cầu **“Chỉ cần chia sẻ biến động số dư”**. Phần “URL website” lúc đăng ký không phải nơi cấu hình webhook.

Vào mục Ngân hàng, liên kết tài khoản nhận tiền của bạn theo quy trình SePay. Tài khoản phải liên kết thành công trước khi thử nhận chuyển khoản thật. Tự nhập OTP trên giao diện ngân hàng/SePay; không gửi OTP cho người hỗ trợ.

## 5. Điền cấu hình Payment của riêng bạn

Trong `infrastructure/generated/platform/settings.env`, thêm hoặc sửa đúng các dòng dưới đây. Không tạo trùng tên biến:

```dotenv
PAYMENT_ENABLED=true
DEPOSIT_PER_GUEST_VND=2000
DEPOSIT_TTL_MINUTES=15
PAYMENT_BANK_BIN=970415
PAYMENT_BANK_NAME=VietinBank
PAYMENT_ACCOUNT_NUMBER=THAY_BANG_SO_TAI_KHOAN_CUA_BAN
PAYMENT_ACCOUNT_NAME=TEN CHU TAI KHOAN CUA BAN
SEPAY_WEBHOOK_SECRET=THAY_BANG_SECRET_NGAU_NHIEN_IT_NHAT_32_KY_TU
```

| Biến | Cách điền |
| --- | --- |
| `PAYMENT_BANK_BIN` | Mã BIN 6 chữ số của ngân hàng, dùng tạo QR. VietinBank là `970415`; đổi đúng nếu dùng ngân hàng khác. Đây không phải số tài khoản. |
| `PAYMENT_BANK_NAME` | Tên ngân hàng khớp định danh trường `gateway` trong webhook SePay. VietinBank dùng `VietinBank`. |
| `PAYMENT_ACCOUNT_NUMBER` | Số tài khoản nhận tiền đã liên kết trong SePay; giữ số 0 đầu nếu có. |
| `PAYMENT_ACCOUNT_NAME` | Tên chủ tài khoản hiển thị cho khách kiểm tra. |
| `SEPAY_WEBHOOK_SECRET` | Chuỗi bí mật dùng ký HMAC; phải giống chính xác secret trên webhook SePay. Không phải token đăng nhập hay API key SePay. |
| `DEPOSIT_PER_GUEST_VND` | Tiền cọc cho một người. Ví dụ 2.000 đồng × 2 khách = 4.000 đồng. |
| `DEPOSIT_TTL_MINUTES` | Thời gian cho phép trả cọc, ví dụ 15 phút. |

Setup đã tạo secret ngẫu nhiên; bạn có thể giữ secret đó và dùng nó cho webhook mới. Nếu cần tạo secret mới, chạy trên máy mình rồi lưu riêng:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Không chụp/gửi file settings, không commit `.env`, secret hay private key lên GitHub. Không dùng thông tin ngân hàng/secret của người viết hướng dẫn.

## 6. Chạy project và kiểm tra

Từ thư mục `infrastructure`:

```powershell
npm run platform:up
npm run platform:check
```

Lệnh đầu chuẩn bị cấu hình, build image, chạy migration/seed và đợi các service healthy. Lần đầu có thể mất vài phút.

Mở:

- Web: `http://localhost:5174`.
- Kiểm tra Gateway: `http://localhost:8081/health/ready`.
- Kiểm tra chính sách cọc: `http://localhost:8081/api/payments/policy`.

Policy phải có `enabled: true`, đúng tiền cọc và TTL đã đặt. Endpoint policy không công bố số tài khoản hoặc secret.

Tài khoản quản lý do Auth tạo từ `BOOTSTRAP_MANAGER_EMAIL` và `BOOTSTRAP_MANAGER_PASSWORD` trong settings của **máy bạn**. Đăng nhập web bằng tài khoản đó. Role quản lý là `MANAGER`; tài khoản khách có thể tự đăng ký, nhân viên tạo qua màn Staff bằng manager. Không cần dùng tài khoản demo của người khác.

Nếu đổi bank/secret, chạy lại `npm run platform:up` để container nhận cấu hình mới. Tạo booking mới để test; booking cũ giữ thông tin ngân hàng/tiền cọc đã chụp tại thời điểm tạo.

## 7. Mở relay chỉ dành cho webhook

Tại thư mục `TableBooking`, tạo file `sepay-webhook-relay.cjs` với nội dung sau. File này không chứa secret:

```js
const http = require('node:http');
const webhookPath = '/api/payments/webhooks/sepay';
const upstream = process.env.GATEWAY_URL || 'http://127.0.0.1:8081';
const port = Number(process.env.RELAY_PORT || 18090);

http.createServer(async (req, res) => {
  res.setHeader('cache-control', 'no-store');
  if (req.url !== webhookPath) return res.writeHead(404).end();
  if (req.method !== 'POST') return res.writeHead(405, { allow: 'POST' }).end();
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 262144) { res.writeHead(413).end(); req.destroy(); return; }
      chunks.push(chunk);
    }
    const headers = { 'content-type': req.headers['content-type'] || 'application/json' };
    for (const name of ['x-sepay-timestamp', 'x-sepay-signature']) {
      if (typeof req.headers[name] === 'string') headers[name] = req.headers[name];
    }
    const response = await fetch(upstream + webhookPath, {
      method: 'POST', headers, body: Buffer.concat(chunks),
      signal: AbortSignal.timeout(15000),
    });
    res.writeHead(response.status, { 'content-type': 'application/json' });
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    if (!res.headersSent) res.writeHead(502);
    res.end();
  }
}).listen(port, '127.0.0.1', () => console.log(`Webhook relay: 127.0.0.1:${port}`));
```

Mở terminal thứ nhất ở nơi lưu file và chạy:

```powershell
node .\sepay-webhook-relay.cjs
```

Giữ terminal này chạy. Relay chuyển nguyên byte body và hai header chữ ký sang Gateway; không parse rồi stringify payload vì làm vậy có thể khiến HMAC sai.

Nếu Gateway dùng cổng khác, đặt trước khi chạy relay:

```powershell
$env:GATEWAY_URL = 'http://127.0.0.1:CONG_GATEWAY_CUA_BAN'
node .\sepay-webhook-relay.cjs
```

Thay `CONG_GATEWAY_CUA_BAN` bằng số thật. Nếu dùng đúng mặc định 8081 thì không cần bước này.

## 8. Mở Cloudflare tunnel

Tải `cloudflared` từ [trang cài đặt chính thức](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/), chọn đúng hệ điều hành/kiến trúc. Trên Windows, có thể lưu và đổi tên binary thành `cloudflared.exe` trong thư mục `TableBooking`.

Mở terminal thứ hai tại thư mục đó:

```powershell
.\cloudflared.exe tunnel --url http://127.0.0.1:18090 --no-autoupdate --protocol http2
```

Tìm URL dạng:

```text
https://TEN-NGAU-NHIEN.trycloudflare.com
```

URL webhook đầy đủ để điền SePay là:

```text
https://TEN-NGAU-NHIEN.trycloudflare.com/api/payments/webhooks/sepay
```

Thay toàn bộ phần tên ngẫu nhiên bằng URL terminal của **bạn**. Không dùng URL của người khác hoặc URL minh họa. Giữ terminal tunnel chạy.

Quick Tunnel không cần domain hoặc tài khoản Cloudflare, phù hợp test. Dừng và mở phiên tunnel mới có thể đổi URL; phải cập nhật URL trong SePay. Nếu cấu hình Cloudflare cũ làm Quick Tunnel không khởi động, kiểm tra hướng dẫn chính thức; không xóa cấu hình tunnel đang dùng cho việc khác. [Tài liệu Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/).

## 9. Tạo webhook SePay

Vào **Tích hợp WebHooks → Thêm webhook**:

1. **Cơ bản:** tên tùy ý; URL đầy đủ ở bước 8; chọn **Tiền vào**, **JSON (`application/json`)**, bật gửi lại khi server lỗi.
2. **Tài khoản:** chọn đúng tài khoản ngân hàng đã điền trong Payment. Khi test ban đầu, tránh bộ lọc mã thanh toán khiến giao dịch hợp lệ bị bỏ qua.
3. **Bảo mật:** chọn **HMAC-SHA256**, nhập cùng secret với `SEPAY_WEBHOOK_SECRET`. Không chọn API Key/OAuth/Không xác thực vì backend hiện dùng HMAC.
4. **Cảnh báo:** chọn theo nhu cầu rồi lưu, bảo đảm webhook đang hoạt động.

Đối chiếu giao diện mới nhất trong [hướng dẫn tạo webhook SePay](https://developer.sepay.vn/vi/sepay-webhooks/tao-webhook).

## 10. Bấm “Gửi thử” để kiểm tra kết nối

Trong danh sách webhook, mở menu của webhook vừa tạo → **Gửi thử**. Xem kết quả hoặc lịch sử gửi.

Kết quả mong đợi của bản Payment hiện tại: HTTP `201` và JSON `{"success":true}`. Một phản hồi HTTP 2xx với `success: true` là thành công.

Nút này gửi payload mẫu; **không phải tiền thật và không làm booking chuyển sang đã trả cọc**. Bản đã sửa nhận probe `id=0` sau xác minh HMAC rồi trả thành công, không ghi giao dịch hoặc phát event thanh toán.

Mở URL webhook bằng thanh địa chỉ trình duyệt là request GET; relay trả `405` là bình thường. Nó chỉ nhận POST từ SePay. Không dùng việc mở URL bằng trình duyệt để kết luận thanh toán đã hoạt động.

## 11. Test một booking thật trên máy bạn

1. Đăng nhập tài khoản khách, tạo booking mới, chọn ngày và ca còn trống.
2. Mở chi tiết booking; kiểm tra QR, ngân hàng, số tài khoản, số tiền và nội dung chuyển khoản đều thuộc cấu hình của bạn.
3. Nếu chọn thử bằng tiền thật, dùng một khoản nhỏ theo mức cọc đã cấu hình và chỉ chuyển sau khi kiểm tra người nhận. Quét QR, giữ nguyên **số tiền và nội dung**, chuyển trong thời hạn.
4. Xem SePay đã nhận giao dịch và webhook có lịch sử gửi thành công.
5. Web chuyển từ **Awaiting deposit** sang **Deposit received**. Nếu cần, bấm Refresh.
6. Đăng nhập manager, mở Reservations, chọn đúng **ngày và ca** của booking. Booking trả cọc vẫn có thể ở **Pending confirmation**; manager còn phải xác nhận và xếp bàn.
7. Kiểm tra timeline và thông báo; email demo được lưu tại Mailpit `http://localhost:8025`, không gửi tới hộp thư thật.

Dashboard thống kê cả ngày; danh sách Reservations lọc theo ca. Đặt Dinner nhưng đang lọc Lunch thì danh sách rỗng là đúng bộ lọc.

### Riêng VietinBank

Nội dung phải bắt đầu bằng `SEVQR`, sau đó là mã booking Payment tạo, ví dụ:

```text
SEVQR BK0123456789ABCDEF0123
```

Đây chỉ là ví dụ; dùng đúng nội dung từ booking của bạn. Backend đã sửa tự thêm tiền tố này vào cả QR và nội dung hiển thị. Nếu QR/nội dung chưa có `SEVQR`, cập nhật đúng phiên bản Payment rồi tạo booking mới trước khi thử chuyển tiền. SePay nêu yêu cầu này trong [hướng dẫn VietinBank](https://docs.sepay.vn/ket-noi-vietinbank.html).

Không tự đánh dấu PAID hoặc chuyển lại chỉ vì web chưa cập nhật. Kiểm tra sao kê, giao dịch SePay và lịch sử webhook trước để tránh trả hai lần.

## 12. Chẩn đoán nhanh

| Hiện tượng | Kiểm tra/cách xử lý |
| --- | --- |
| Không truy cập được URL / Cloudflare 502 | Docker/Gateway, terminal relay và terminal tunnel còn chạy không; cổng relay có đúng 18090; máy có ngủ không. |
| HTTP 401 | Chọn HMAC; secret giống nhau; Payment đã recreate sau đổi env; đồng hồ máy đúng; relay giữ nguyên body và header chữ ký. |
| HTTP 400 khi Gửi thử | Kiểm tra JSON, phiên bản Payment hỗ trợ probe `id=0`; xem mã lỗi, không bỏ qua validation toàn bộ webhook để “sửa”. |
| HTTP 404 | Kiểm tra chính xác `/api/payments/webhooks/sepay`, không thêm/bớt `/api`, không thêm dấu `/` cuối khi dùng relay này. |
| HTTP 405 khi mở bằng browser | Browser đang GET; webhook yêu cầu POST. Dùng Gửi thử trên SePay. |
| Policy báo disabled | Sửa `PAYMENT_ENABLED=true` trong settings, chạy lại `platform:up`. |
| Tiền đến ngân hàng nhưng SePay chưa có giao dịch | Kiểm tra liên kết ngân hàng, chế độ test/live, bộ lọc và tiền tố `SEVQR` của VietinBank. |
| SePay có giao dịch nhưng web chưa PAID | Kiểm tra webhook của đúng máy; account/bank/mã BK/số tiền; booking còn hạn; payment logs và mục reviews. HTTP 2xx không đồng nghĩa mọi giao dịch đều được ghép với booking. |
| Đổi tài khoản nhưng QR cũ vẫn là tài khoản cũ | Booking giữ snapshot lúc tạo. Tạo booking mới. |
| Đã trả cọc nhưng manager không thấy | Chọn đúng ngày và Dinner/Lunch; chờ RabbitMQ xử lý, refresh; kiểm tra service/broker healthy. |
| Cổng 5672/15672 bị chiếm | Chỉnh `RABBITMQ_AMQP_PORT` và `RABBITMQ_MANAGEMENT_PORT` trong `.env` của infrastructure sang cổng trống trước khi chạy lại. Không dừng service của project khác tùy tiện. |
| npm không tìm thấy shared contract | Kiểm tra file vendor đã được clone và lockfile đúng; không trỏ tới đường dẫn tuyệt đối hoặc thư mục máy người khác. |

Xem trạng thái từ `infrastructure`:

```powershell
npm run platform:status
npm run platform:check
docker compose --env-file .env --env-file generated/platform/compose.env -f compose.yaml -f compose.dev.yaml -f compose.platform.yaml logs --tail=80 payment operations booking
```

Chỉ chia sẻ mã lỗi/thời gian/booking ID khi nhờ hỗ trợ; che token, secret, số tài khoản và dữ liệu khách trong log nếu có.

## 13. Dừng và test lần sau

- Nhấn `Ctrl+C` tại terminal tunnel và relay.
- Từ `infrastructure`, chạy `npm run platform:stop` nếu muốn dừng app; dữ liệu vẫn giữ trong volume, broker/backlog có thể còn chạy.
- Lần sau chạy `npm run platform:up`, mở relay và tunnel lại, cập nhật URL mới trong SePay rồi Gửi thử.
- Không dùng `docker compose down -v` để “restart”, vì xóa volume sẽ mất dữ liệu local.
- Khi không test nữa, tắt webhook tương ứng trên SePay để không gửi vào URL đã hết hiệu lực.

Nếu nhiều người cùng test, mỗi người có **backend/database, tài khoản ngân hàng liên kết, webhook, HMAC secret và URL tunnel riêng**. Pull repo không mang theo các thông tin này. Không để một webhook trỏ lần lượt qua nhiều database mà vẫn dùng lại booking cũ.

## 14. Giới hạn của bản demo

- Một máy và một broker; chưa phải triển khai HA hoặc máy chủ chạy 24/7.
- “Gửi thử” chỉ kiểm tra kết nối/chữ ký; muốn xác nhận cả luồng ngân hàng phải có giao dịch tương ứng hoặc sandbox đúng cấu hình.
- Nhận cọc không tự xác nhận bàn.
- Hiện tại hủy/từ chối booking đã trả cọc có thể tạo `REFUND_REQUIRED`; **chưa có chuyển khoản hoàn tiền tự động**. Thống nhất chính sách cọc với nhóm, không coi một nhãn trạng thái là tiền đã được hoàn.
- Không chạy test giả lập callback bằng secret/ngân hàng thật trên dữ liệu thật. Bộ `payment-test:*` dùng stack riêng cho test tự động.
