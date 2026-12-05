# Validation — 1.0.0

Kiểm tra local ngày 05/12/2026, Node 24.19 trên Windows và image Node 24 Alpine. CI được cấu hình Node 22/24; kết quả dưới đây là kết quả local, không thay cho trạng thái GitHub Actions.

| Phạm vi | Kết quả |
| --- | --- |
| Package: generated types, TypeScript CJS/NodeNext, JSON Schema, ESM/CJS, HTTP refs | 15 test pass |
| Booking: build, lint, Jest | 27 test pass |
| Operations: build, unit | 13 test pass |
| Payment: build, lint, HTTP/HMAC/reconciliation/QR | 23 test pass |
| Tracking: build, lint, unit | 6 test pass |
| Notification: build, lint, unit | 6 test pass |
| Operations: real PostgreSQL/RabbitMQ integration | 21 test pass |
| Tracking: DB/HTTP integration | 4 test pass (gồm suite cha) |
| Notification: DB/HTTP/SMTP-worker integration | 5 test pass (gồm suite cha) |
| Infrastructure: unit/configuration | 11 test pass |
| Infrastructure: real broker/permissions | 10 test pass |
| Docker: 8 images của platform | Build thành công, stack test healthy |
| End-to-end: HTTP/Auth/DB/RabbitMQ/SMTP, callback bank giả lập | 11 nhóm pass |
| Relay trong hướng dẫn SePay | POST-only, path isolation, raw UTF-8 body, HMAC headers, response forwarding pass |

E2E chạy 16:05:33–16:06:33 (Asia/Saigon), ngày 05/12/2026. [Báo cáo máy đọc](reports/payment-flow-test.json).

## Notification outage

Test SIGKILL container Notification của `restaurant-payment-e2e` với auto-restart tạm tắt. Trong khi `Running=false`:

- Booking tạo mới và xác nhận thành công: `CONFIRMED`.
- Callback HMAC test được đối soát: deposit `PAID`.
- Tracking đã cập nhật `CONFIRMED`.
- `notification.lifecycle.q`: **0 consumer, 2 message ready**.

Sau start lại và khôi phục restart policy:

- Queue: **1 consumer, 0 message ready**.
- REQUESTED và CONFIRMED: mỗi loại 1 notification.
- Email CONFIRMED: `SENT`.

Xem [kịch bản trình bày với giảng viên](NOTIFICATION-OUTAGE-DEMO.md). Trong thời gian outage, chức năng thông báo/email bị gián đoạn; kết luận chỉ là lỗi Notification không chặn các nghiệp vụ chính đã kiểm tra.

## Phạm vi bàn giao

Package, schema và tài liệu đã phát hành tại shared-contracts v1.0.0. Theo yêu cầu bàn giao tiếp theo, năm adapter service, vendor tgz, lockfile, Dockerfile, test fault-injection và tài liệu được commit/push vào từng repo backend, infrastructure và docs của tổ chức TableBooking. FE đã khớp remote main, không có thay đổi mới cần commit. Env thực tế được bàn giao riêng tư; template đầy đủ và hướng dẫn sinh env nằm ở infrastructure/ENVIRONMENT.md.

Không thay đổi wire format v1 hoặc chính sách hoàn cọc. Không chạy callback giả lập trên dữ liệu ngân hàng thật. Các bài test fault injection dùng stack riêng, không tắt Notification/broker của bộ demo đang nhận giao dịch.

Chưa kiểm chứng production HA, tải lớn, backup/restore hoặc crash cả host. Không suy diễn các test này thành cam kết exactly-once delivery hay uptime production.
