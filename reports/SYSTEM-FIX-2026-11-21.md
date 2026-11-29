# Khắc phục các lỗi sau kiểm thử — 21–22/11/2026

Đã sửa và kiểm tra lại cả **6 nhóm lỗi F01–F06** trên http://127.0.0.1:5174. **15/15 ca UI/API hồi quy đạt**, không có runtime exception; bản sửa Booking, Operations và web đã được build và cập nhật vào stack local.

| Nhóm | Thay đổi | Bằng chứng |
| --- | --- | --- |
| F01 | [Table plan](../../web-client/src/components/staff/ReservationTablePlan.tsx) lấy tất cả trang của đúng slot, độc lập với bộ lọc/trang danh sách. Xem All dining times có hai sơ đồ riêng. COMPLETED giữ allocation; bàn/khu vực đóng không hiện Available. Loading/error thể hiện chưa xác định, có Retry. | PLAN-FILTER, PLAN-ALL, PLAN-ERROR, RESPONSIVE; test phân trang và lỗi trang sau. |
| F02 | [Booking response](../../booking-service/src/booking/types.ts) trả contactPhone đã lưu; [Operations DTO](../../operations-service/src/operations/domain.ts) trả email, phone và note cho STAFF/MANAGER. [Client](../../web-client/src/api/operations.ts) giữ đủ mapping; contract được cập nhật. | CONTACT-CUSTOMER, CONTACT-STAFF; unit Booking và integration Operations. |
| F03 | [Stats](../../operations-service/src/operations/reservation.service.ts) đếm đủ tám trạng thái; Dashboard/Statistics có Declined và Seated, tổng counter khớp total. | STATS; integration tạo SEATED thật dưới Clock kiểm soát và REJECTED, đối chiếu tổng. |
| F04 | My reservations và Reservations tách error khỏi empty, có [Try again](../../web-client/src/components/ui/LoadError.tsx). Kết quả gắn với query hiện tại, bỏ response cũ khi bộ lọc đổi. | ERROR-CUSTOMER, ERROR-STAFF: 503 có kiểm soát rồi tải lại dữ liệu thật thành công. |
| F05 | [Profile](../../web-client/src/pages/auth/ProfilePage.tsx) gửi chuỗi rỗng khi người dùng xóa điện thoại. | PROFILE-CLEAR: PATCH, GET và F5 đều giữ giá trị rỗng. |
| F06 | Staff có Cancel reservation cho REQUESTED ở cả danh sách và chi tiết; giữ reason, expectedVersion và quy tắc cutoff phía server. | CANCEL-DETAIL, CANCEL-LIST; phân biệt CANCELLED với Declined/REJECTED. |

Đã đổi nhãn nút **Created table → Create table**. Auth được chuẩn hóa bằng formatter của repo; **npm run check** (tsc + Prettier) và build đã qua, cùng 12 test với PostgreSQL riêng.

## Kiểm tra đã thực hiện sau sửa

| Phạm vi | Kết quả |
| --- | --- |
| Web | 18/18 unit/API tests; lint exit 0; production build và Docker build qua. |
| Booking | 23/23 unit tests; 21/21 PostgreSQL/RabbitMQ integration; lint/typecheck/build qua. |
| Operations | 12/12 unit tests; 17/17 PostgreSQL/RabbitMQ integration; typecheck/build qua. |
| Auth | 12/12 PostgreSQL tests; check/Prettier/build qua. |
| Gateway | 21/21 tests, gồm allowlist 41 operations và ba vai trò. |
| Browser | 15/15 ca, Customer/Staff/Manager riêng, desktop 1440/1024 và mobile 390px; không overflow hoặc runtime exception. |
| Platform smoke | Qua: Auth thật, RBAC/owner/idempotency, REQUESTED → CONFIRMED → CANCELLED, Booking/Tracking đồng bộ, notifications/preferences, ba email Mailpit, TLS và cô lập tài khoản DB/MQ. |

Lỗi metadata đã có test đỏ trước khi sửa. Kiểm thử table-plan error ban đầu tái sử dụng snapshot đã tải nên không phát request; đã chạy lại ở browser context mới, xác minh lỗi tải ban đầu và Retry thật, không sửa sản phẩm để phục vụ test.

## Dữ liệu và giới hạn

- Các booking hồi quy đã kết thúc; **0 booking đang hoạt động, 0 allocation chưa giải phóng**; Staff thử đã vô hiệu hóa. Booking hiện có của người dùng không bị sửa.
- Không đổi schema DB hoặc event RabbitMQ; chỉ bổ sung field response/counter và cập nhật HTTP contract.
- Các bước check-in/seat/complete trong cửa sổ thời gian được xác minh bằng integration với Clock riêng. Không khẳng định đã chạy trọn chuỗi UI ở giờ phục vụ thực.
- Web còn warning lint từ code cũ và cảnh báo bundle trên 500 kB; không còn lỗi build hoặc lỗi formatter Auth. Các cảnh báo này không phải sáu lỗi chức năng đã nêu.

[Kết quả từng ca và kiểm tra cleanup](./SYSTEM-FIX-2026-11-21.json). [Ảnh table plan trên mobile](./system-fix-2026-11-21/table-plan-mobile.png).

## Kiểm tra lại ngày 22/11/2026

Sau khi stack local khởi động lại, đã xác minh 10 container healthy, topology RabbitMQ đúng; chạy lại 18 test frontend, production build, check Auth và platform smoke đều qua. Smoke đối chiếu ba trạng thái và ba email thật trong Mailpit. 15 ca UI/API chi tiết phía trên được thực hiện ngày 21/11; đây là lần kiểm tra hệ thống bổ sung ngày 22/11.
