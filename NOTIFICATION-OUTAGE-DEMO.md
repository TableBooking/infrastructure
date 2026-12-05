# Demo với giảng viên: Notification Service tạm ngừng

## Điều cần chứng minh

**Một service phụ trợ bị ngừng không kéo theo toàn bộ nghiệp vụ đặt bàn.** Khi Notification ngừng, hệ thống vẫn nhận booking, xử lý tiền cọc, xác nhận/xếp bàn và cập nhật Tracking. Riêng thông báo/email bị chậm. RabbitMQ giữ event; Notification trở lại thì xử lý phần còn chờ.

Không nói “mọi chức năng đều bình thường”: API thông báo có thể không truy cập được, email chưa gửi. Không nói RabbitMQ bảo đảm exactly-once; hệ thống dùng delivery at-least-once kết hợp inbox/idempotency để chống xử lý trùng.

## Bằng chứng đã chạy ngày 05/12/2026

Test trên stack Docker riêng `restaurant-payment-e2e`, với HTTP/Auth/database/RabbitMQ/SMTP thật và callback ngân hàng giả lập có chữ ký bằng secret test. Không dùng tiền thật.

| Quan sát | Notification bị SIGKILL | Sau khi bật lại |
| --- | --- | --- |
| Container Notification | `Running=false` | Đã chạy lại |
| Booking mới | `CONFIRMED` | Vẫn `CONFIRMED` trước bước dọn fixture |
| Tiền cọc booking | `PAID` | Đã xử lý trước lúc service phục hồi |
| Tracking | `CONFIRMED` | Đồng bộ với Booking |
| Consumer của `notification.lifecycle.q` | `0` | `1` |
| Event đang chờ tại queue | `2` | `0` |
| Thông báo REQUESTED/CONFIRMED | Chưa được xử lý trong lúc service chết | Mỗi loại đúng 1 bản ghi |
| Email xác nhận | Chưa gửi | `SENT` |

Booking minh họa của lần kiểm thử: `283c5a4d-6be5-43b8-96cb-77d6a56d11d8`. Test đã hủy booking sau bước chứng minh để trả bàn, nên xem báo cáo để thấy trạng thái **tại thời điểm outage**, không lấy trạng thái cuối cùng sau cleanup thay cho bằng chứng đó.

Toàn bộ 11 nhóm E2E đều pass trong lần chạy 16:05:33–16:06:33 giờ Việt Nam. Báo cáo gốc: `infrastructure/reports/payment-flow-test.json`, mục bắt đầu bằng `Notification crash`.

## Cách trình bày trực tiếp, khoảng 3–5 phút

Chỉ thao tác trên stack test riêng. Không dừng Notification của môi trường đang nhận chuyển khoản thật.

### Chuẩn bị

Từ thư mục `infrastructure` của bản source đã có test mới:

```powershell
npm run payment-test:up
```

Stack này mở web tại `http://localhost:15179`, Gateway tại `http://localhost:18089`, Mailpit tại `http://localhost:18029`. Nó khác web demo thường ở cổng 5174. Database/queue là của stack riêng.

Đăng nhập manager bằng tài khoản bootstrap trong `generated/platform/settings.env` của máy demo; đăng ký một tài khoản khách riêng trên web 15179. Không đưa file settings, token hoặc mật khẩu lên màn chiếu.

### Bước 1 — Cho thấy hệ thống đang chạy

Mở web, danh sách booking/Tracking và Mailpit. Mở terminal:

```powershell
docker ps --filter name=restaurant-payment-e2e --format 'table {{.Names}}\t{{.Status}}'
```

Nói: “Mỗi chức năng chạy trong container riêng. Notification chỉ chịu trách nhiệm thông báo; dữ liệu booking và thanh toán thuộc service khác.”

### Bước 2 — Dừng riêng Notification

```powershell
docker stop restaurant-payment-e2e-notification-1
docker inspect --format '{{.State.Running}}' restaurant-payment-e2e-notification-1
```

Kết quả là `false`. Dùng `docker ps -a` khi cần thấy cả container đã dừng. Dừng bằng lệnh này dễ kiểm soát khi thuyết trình; bài tự động bên dưới kiểm tra mạnh hơn bằng SIGKILL.

### Bước 3 — Vẫn thao tác booking trong lúc Notification tắt

Trên web **15179**, tạo booking mới bằng tài khoản khách, mở chi tiết booking; phía manager chọn đúng ngày và ca để thấy yêu cầu. Đọc timeline/Tracking của booking khi dữ liệu đã được xử lý.

Không đánh giá bằng trang web còn mở sẵn: phải tạo request mới hoặc bấm Refresh để thấy backend vẫn xử lý thật. Không chỉ nhìn container còn “Up” rồi kết luận nghiệp vụ chạy.

Stack test dùng ngân hàng/tài khoản giả: **không chuyển tiền vào QR của stack này**. Booking mới có thể chờ cọc; dùng bài tự động ở phần sau để minh họa đầy đủ PAID → CONFIRMED bằng callback giả lập.

Kiểm tra queue (vhost mặc định là `restaurant`; đổi nếu máy đã cấu hình tên khác):

```powershell
docker exec restaurant-payment-e2e-rabbitmq-1 rabbitmqctl list_queues -p restaurant name messages_ready consumers
```

Chỉ vào dòng `notification.lifecycle.q`: consumer bằng `0`, message chờ tăng khi có event booking mới. Queue của Booking/Tracking vẫn có consumer và hoạt động riêng.

Nói: “Booking không phải chờ Notification phản hồi. Event được lưu trong queue riêng; email chậm nhưng yêu cầu đặt bàn không bị mất.”

### Bước 4 — Bật lại Notification

```powershell
docker start restaurant-payment-e2e-notification-1
docker exec restaurant-payment-e2e-rabbitmq-1 rabbitmqctl list_queues -p restaurant name messages_ready consumers
```

Chờ vài giây, chạy lại lệnh đọc queue: consumer trở lại `1`, message chờ giảm về `0`. Refresh danh sách thông báo và Mailpit để thấy kết quả thực tế. Với một booking chỉ ở REQUESTED, quan sát thông báo/email REQUESTED; không đòi CONFIRMED khi chưa xác nhận bàn.

Nói: “Notification khởi động lại và đọc backlog. Service chính không phải gửi lại toàn bộ request; inbox/idempotency xử lý việc message có thể được giao lại.”

### Bước 5 — Cho xem kiểm thử tự động đầy đủ

Đảm bảo Notification đã chạy lại, rồi:

```powershell
npm run payment-test:run
```

Bài test mới tự thực hiện:

1. Tắt auto-restart của đúng container test, SIGKILL Notification và xác nhận `Running=false`.
2. Tạo booking qua Gateway/Auth thật; mô phỏng callback HMAC bằng secret test.
3. Kiểm tra `PAID`, confirm bàn thành công, Booking/Tracking cùng `CONFIRMED` khi Notification vẫn tắt.
4. Đo queue có `0 consumer` và ít nhất 2 event mới đang chờ.
5. Bật lại Notification trong khối `finally`, khôi phục restart policy.
6. Đợi queue về 0, mỗi notification đúng 1 bản ghi, email xác nhận `SENT`.

Console phải hiện:

```text
PASS Notification crash does not block bookings, payment, confirmation or tracking; backlog recovers
```

Xem bằng chứng mới nhất, không in file chứa secret:

```powershell
$report = Get-Content ./reports/payment-flow-test.json -Raw | ConvertFrom-Json
$report.scenarios | Where-Object { $_.name -like 'Notification crash*' } | ConvertTo-Json -Depth 8
```

## Câu trả lời ngắn khi giảng viên hỏi “Vì sao vẫn chạy?”

“Các service tách trách nhiệm và không phụ thuộc đồng bộ vào Notification. Booking/Operations/Payment ghi dữ liệu và outbox của mình, RabbitMQ phân phối event tới queue riêng của từng consumer. Khi Notification chết, chỉ phần thông báo bị gián đoạn; queue giữ message. Khi service sống lại, nó xử lý backlog. Em chứng minh bằng request nghiệp vụ mới lúc container đã dừng, số consumer/message trong queue, và thông báo thực sự được gửi sau recovery.”

## Giới hạn cần nói đúng

- Demo này giả định Gateway, Auth, database và RabbitMQ còn hoạt động.
- Mất Notification khác mất cả máy hoặc mất broker; đây không phải chứng minh HA toàn hệ thống.
- API thông báo có thể lỗi trong thời gian outage; giao diện cần xử lý lỗi phần này độc lập.
- Hai event/request khác nhau vẫn có thể tới sai thứ tự; Tracking và consumer xử lý version, không dựa vào một thứ tự tuyệt đối của toàn broker.
- Email lịch sử quá cũ có thể bị bỏ qua theo chính sách worker để không gửi thông tin lỗi thời; kết quả mong đợi là trạng thái hiện hành đúng.
- Khi demo xong, luôn bật lại Notification hoặc dừng stack test bằng `npm run payment-test:stop`, giữ nguyên dữ liệu/volume để xem lại báo cáo.
