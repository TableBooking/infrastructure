# Kiểm thử quy trình đặt bàn và đặt cọc — 28/11/2026

## Kết quả

Đã chạy các service thật trong Docker với PostgreSQL, RabbitMQ và SMTP/Mailpit thật, trên project/network/volumes riêng `restaurant-payment-e2e`. Webhook ngân hàng được giả lập bằng chữ ký HMAC hợp lệ; không có chuyển tiền hoặc hoàn tiền thật.

| Nhóm | Kết quả |
| --- | --- |
| Unit/HTTP tests đã chạy lại | 127 passed |
| Payment PostgreSQL integration | 1 passed, không còn skip |
| Booking PostgreSQL/RabbitMQ integration | 21 passed |
| Operations PostgreSQL/RabbitMQ integration | 21 passed |
| Infrastructure RabbitMQ integration | 10 passed |
| Tracking integration (PGlite + HTTP) | 4 passed |
| Notification integration (PGlite + SMTP/HTTP) | 5 passed |
| Luồng đặt bàn/cọc qua HTTP thật | 10/10 nhóm đạt |
| Build Docker | 8 images build thành công |

Chi tiết luồng tự động: [payment-flow-test.json](payment-flow-test.json). PGlite là PostgreSQL nhúng trong các test độc lập của Tracking/Notification; hai service này còn được kiểm tra với PostgreSQL/RabbitMQ thật trong luồng E2E.

## Các trường hợp đã chạy

1. Auth thật, tài khoản khách/nhân viên, JWT, phân quyền và chính sách cọc.
2. Tạo yêu cầu 4 người, cọc 200.000đ, QR riêng, chặn đọc cọc của người khác, replay Idempotency-Key không tạo thêm booking.
3. Nhân viên chưa được xác nhận khi chưa nhận cọc. Webhook giả chữ ký trả 401 và không đổi trạng thái.
4. Nhiều webhook cùng giao dịch chạy đồng thời hoặc dùng lại mã ngân hàng chỉ ghi nhận một lần; QR đóng sau PAID.
5. Có cọc thì xác nhận/phân bàn; Booking, Tracking và Notification/email cập nhật theo lifecycle thật.
6. Hủy sau khi có cọc chuyển yêu cầu hoàn tiền và giải phóng bàn; chuyển thêm không xóa cờ cần hoàn.
7. Chuyển thiếu hoặc chuyển nhiều lần cần đối soát, không tự cộng dồn thành đã trả cọc, không tự xác nhận bàn.
8. Chuyển thừa, sai tài khoản và giao dịch tiền ra không được coi là cọc hợp lệ.
9. Hết hạn làm Operations từ chối booking; tiền tới muộn đưa vào yêu cầu hoàn và không mở lại booking. Test chỉ rút ngắn deadline của booking thử trong DB riêng; worker và event vẫn chạy thật.
10. Khi RabbitMQ dừng, webhook vẫn commit tiền/outbox; Operations chưa cho confirm. Khởi động broker lại thì outbox phục hồi và có thể confirm.

Operations integration bổ sung kiểm tra payment event tới trước booking và event phiên bản cũ tới sau PAID. Infrastructure integration kiểm tra account Payment nhận đúng queue, publish được event cọc, và Booking không được giả làm Payment để publish event đó.

## Kiểm tra giao diện với backend thật

Không chặn hoặc giả lập API trên trình duyệt:

- Chọn T02 cho 4 người và gửi đặt bàn từ form.
- Trang chi tiết hiển thị QR 200.000đ, tài khoản Sandbox và mã chuyển khoản do Payment tạo.
- Sau callback HMAC, trang tự chuyển sang đã nhận cọc và ẩn QR.
- Sau xác nhận tại Operations, trang tự hiện CONFIRMED và bàn T02.
- Gửi hủy qua dialog trên giao diện: command ACCEPTED, booking CANCELLED, hiển thị cần xử lý hoàn tiền.
- Kiểm tra desktop 1440px và mobile 390px không tràn ngang.

Booking kiểm chứng trên trình duyệt: `a02c209e-d13c-424e-8eff-5339f1d6aa0d` trong database test riêng.

## Lỗi phát hiện và đã sửa

- Test Operations vẫn chờ 4 migration, trong khi có thêm migration cọc thành 5. Bộ test bị dừng ở setup; đã sửa và chạy lại đủ 21 tests đạt.
- Test Infrastructure vẫn chờ 12 queue/14 binding trước khi thêm Payment. Đã cập nhật thành 15 queue/19 binding và bổ sung test quyền publish/consume của Payment; 10 tests đạt.
- Lượt E2E đầu vượt rate limit mặc định 100 request/phút do nhiều kịch bản/polling cùng một IP. Đây là giới hạn hoạt động đúng; nâng giới hạn **chỉ trong stack thử**, cấu hình runtime chính không đổi.

Chưa phát hiện lỗi nghiệp vụ đặt cọc trong các kịch bản đã chạy. Tất cả DLQ của stack E2E đều rỗng sau các kịch bản tự động. Không suy diễn kết quả này thành bảo đảm mọi tình huống vận hành đều không có lỗi.

## Chạy lại

Từ repo Infrastructure:

```powershell
npm run payment-test:up
npm run payment-test:run
npm run payment-test:stop
```

Stack dùng Web 15179, Gateway 18089, PostgreSQL 15549 và Mailpit 18029. Thông tin thử ở `generated/payment-e2e/` không được commit. `stop` giữ dữ liệu để kiểm tra lại, không xóa volume hoặc dừng stack khác.

## Chưa kiểm tra bằng dịch vụ ngân hàng thật

Chưa dùng webhook thực từ SePay hoặc quét/chuyển tiền từ ứng dụng ngân hàng. Trước khi thu tiền thật vẫn cần cấu hình tài khoản nhận, HTTPS ingress, secret SePay và thử giao dịch nhỏ. Hoàn tiền/khấu trừ hóa đơn hiện do nhân viên xử lý theo chính sách nhà hàng.
