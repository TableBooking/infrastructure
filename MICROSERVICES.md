# Ranh giới service và cách dùng shared contracts

Cập nhật 05/12/2026 cho bản tích hợp local. Đây là mô tả hiện trạng triển khai, không thay thế các endpoint còn được đánh dấu planned trong OpenAPI.

## Trách nhiệm

| Thành phần | Sở hữu dữ liệu/nghiệp vụ | Giao tiếp |
| --- | --- | --- |
| Auth | Users, roles, phiên đăng nhập, khóa ký JWT | HTTP qua Gateway |
| API Gateway | Routing, kiểm tra token/policy đầu vào, giới hạn request | HTTP tới từng backend; không truy cập DB/broker |
| Booking | Yêu cầu đặt bàn, idempotency, cancellation commands, projection trả cho khách | HTTP; outbox → RabbitMQ; consumer lifecycle |
| Operations | Catalog, bàn/ca, state machine, xếp bàn, version reservation, projection cọc | HTTP; consumer requests/payment; outbox lifecycle |
| Payment | Cọc, snapshot bank/amount, HMAC SePay, đối soát, expiry/review | HTTP; consumer booking/state; outbox deposit-updated |
| Tracking | Lịch sử và projection version của booking | Queue lifecycle riêng; HTTP |
| Notification | In-app notifications, preference snapshots, email jobs/retry | Queue lifecycle riêng; HTTP và SMTP |

Các repo/service build thành image riêng. Auth giữ private key; backend và Gateway chỉ xác minh public key. Backend vẫn kiểm tra role/ownership của mình, không chỉ dựa vào Gateway. Service không import NestJS module/entity/repository của service khác.

Booking và Payment kết nối PostgreSQL Supabase bằng URI riêng; mặc định dùng schema `booking` và `payment` để có thể cùng project mà không trùng bảng hoặc lịch sử migration. Hai schema cùng dùng một tài khoản quản trị không phải ranh giới phân quyền; dùng project/tài khoản riêng nếu cần cô lập quyền truy cập. Auth, Operations, Tracking và Notification dùng database/tài khoản PostgreSQL local riêng. Runtime không JOIN/ghi DB của service khác. Tracking/Notification còn tách role migration và runtime.

## Shared contracts không biến hệ thống thành monolith

`@tablebooking/contracts` chỉ chứa wire schema, types, constants, validation và tài liệu HTTP. Nó không kết nối database, không phát request, không có state machine hoặc logic hoàn cọc.

Năm service dùng RabbitMQ đã được tích hợp trong bản local. Mỗi service mang file `vendor/tablebooking-contracts-1.0.0.tgz` cùng lockfile, nên build không cần source service khác, shared folder hay GitHub token. Khi nâng phiên bản, cập nhật dependency từng service theo rollout đã thống nhất; không tự kéo nhánh main lúc startup.

Các file event schema cũ còn ở một số repo chỉ là snapshot lịch sử, không còn là đầu vào runtime validation sau khi adapter đã chuyển sang package. Thay đổi contract mới tại repo này; không sửa snapshot rồi cho rằng consumer khác tự nhận thay đổi.

HTTP OpenAPI tổng thể vẫn phân biệt existing/planned/adapt. Snapshot Payment riêng bổ sung nghiệp vụ cọc. Chưa có generated HTTP client chung cho toàn bộ Auth/Gateway/FE; không tuyên bố đã chuyển toàn bộ DTO HTTP vào package.

## RabbitMQ và tính nhất quán cuối cùng

- Exchange domain `restaurant.events` kiểu topic; các queue consumer độc lập, durable.
- 5 queue chính: `booking.lifecycle.q`, `operations.requests.q`, `payment.lifecycle.q`, `tracking.lifecycle.q`, `notification.lifecycle.q`.
- Mỗi queue có retry và DLQ riêng: tổng cộng 15 queue và 19 binding trong topology hiện tại.
- Retry dùng `restaurant.retry`, DLQ dùng `restaurant.dlx`; đều direct. Queue retry mặc định chờ 5 giây rồi trả về queue chính, số lần retry hữu hạn.
- Producer dùng transactional outbox, persistent messages, mandatory routing và publisher confirms. Consumer xử lý inbox/idempotency/version trong transaction rồi ACK.
- Mỗi service dùng tài khoản RabbitMQ riêng với resource/topic permissions. Trường `producer` trong JSON không phải chữ ký; broker permissions và kiểm tra consumer vẫn cần thiết.
- Delivery là **at-least-once**. Xử lý nghiệp vụ chống trùng không đồng nghĩa broker bảo đảm exactly-once. Event khác aggregate hoặc sau retry có thể tới sai thứ tự.
- Trả cọc thành công trước khi Operations nhận event là khoảng trễ hợp lệ. UI/projection hội tụ sau khi queue được xử lý, không dùng transaction xuyên mọi database.

## Khi Notification ngừng chạy

Booking, Payment, Operations và Tracking không gọi đồng bộ Notification để hoàn tất nghiệp vụ. RabbitMQ tiếp tục giữ lifecycle event tại `notification.lifecycle.q` khi consumer Notification vắng mặt.

Trong khoảng ngừng, API thông báo có thể lỗi và email chưa được gửi; không được mô tả phần này là hoạt động đầy đủ. Khi Notification trở lại, consumer xử lý backlog, lưu thông báo và chạy email worker. Inbox/idempotency ngăn lưu trùng event. Email cũ có thể được đánh dấu bỏ qua nếu state mới đã đến, tránh gửi nội dung lỗi thời.

Bài test chứng minh phải dùng broker đang hoạt động, kill container Notification của **stack riêng**, tạo booking → nhận cọc → confirm → đọc Tracking, đo queue backlog, start lại rồi kiểm tra queue được tiêu thụ và email CONFIRMED đã gửi. Không kill stack đang nhận tiền thật để trình diễn.

## Kiểm thử và giới hạn

- Contract: JSON Schema, TypeScript CJS/NodeNext, runtime CJS/ESM, event allowlists, payload sai/field lạ, tham chiếu HTTP.
- Service: unit/HTTP tests và integration với DB/broker thật hoặc database nhúng theo test của repo.
- Toàn hệ thống: `infrastructure` cung cấp `payment-test:up`, `payment-test:run`, `payment-test:stop`; callbacks dùng ngân hàng/secret giả và dữ liệu riêng.
- Kết quả cụ thể và bằng chứng fault injection ghi trong `VALIDATION.md` và báo cáo test đi kèm; chỉ đánh dấu pass sau khi lệnh thực tế hoàn tất.

Đây là demo microservices trên một máy: RabbitMQ classic một node, PostgreSQL một instance, chưa chứng minh HA, chịu tải production, backup/restore hoặc recovery khi mất ổ đĩa. Sự cố broker/host khác với chỉ mất Notification. Không khẳng định khả năng mở rộng/độ sẵn sàng production chỉ dựa vào các test local.
