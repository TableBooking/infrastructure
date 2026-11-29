# Kết quả kiểm thử hệ thống — 21/11/2026

> **Cập nhật sau khắc phục:** cả 6 nhóm lỗi bên dưới đã được sửa và kiểm tra lại. Xem [kết quả sau sửa](./SYSTEM-FIX-2026-11-21.md) — 15/15 ca hồi quy UI/API đạt. Phần còn lại là bằng chứng lịch sử trước khi sửa.

**Kết luận: chưa đạt toàn bộ yêu cầu chức năng.** Có **64/72 ca UI/API/phục hồi đạt**, **8 ca chưa đạt**, quy về **6 vấn đề chức năng** bên dưới. Các bộ kiểm thử tự động đầy đủ nhất có **170 test đạt, 0 test thất bại**. Gate định dạng của Auth chưa đạt.

Thực hiện trên http://127.0.0.1:5174, từ 18:09 đến 18:34 ngày 21/11/2026 (UTC+7). Customer, Customer thứ hai, Staff và Manager dùng các browser context riêng; Guest kiểm tra trước đăng nhập. Tạo dữ liệu riêng, dùng ngày 2027-07-02; không sửa booking có sẵn của người dùng. Không chỉnh sửa source nghiệp vụ/giao diện trong đợt audit này.

Đối chiếu [hợp đồng API](../../docs/restaurant-nestjs-playbook-team/shared/03-API-41-CHI-TIET.md), [test plan](../../docs/restaurant-nestjs-playbook-team/testing/TEST-PLAN.md), [flow kiểm thử local](../TESTING.md). [Kết quả máy đọc được](./SYSTEM-TEST-2026-11-21.json) chứa từng ca, kết quả lệnh và đối chiếu dữ liệu.

## Những vấn đề đã tái hiện

### F01 — P1: Sơ đồ bàn hiện sai tình trạng khi lọc danh sách

- **Ca S12.** Xác nhận bàn T02 cho booking 1747292c-9ab9-4477-878c-162909763e51; vào Reservations, chọn 2027-07-02, Dinner, Pending confirmation, Table plan. Đợi API lọc hoàn tất (response có 1 booking REQUESTED), kiểm tra API booking xác nhận vẫn là CONFIRMED v2; bàn T02 vẫn hiện **Available / Ready to assign**. Ca đã được xác minh lại sau khi dữ liệu tải xong.
- Mong đợi: tình trạng phân bàn phải độc lập với bộ lọc trạng thái và trang danh sách. API vẫn chặn cấp trùng, nên đây là thông tin vận hành sai trên UI, chưa thấy cấp trùng trong DB.
- Nguyên nhân: [getTableOccupancy](../../web-client/src/pages/staff/ReservationsPage.tsx#L235) đọc từ danh sách đã lọc/phân trang. Bộ chọn xác nhận dùng dữ liệu riêng nên vẫn loại được bàn đã phân.
- [Ảnh sơ đồ bàn](./system-test-2026-11-21/table-plan.png). Ưu tiên sửa nguồn occupancy theo đúng slot, toàn bộ trang và trạng thái giữ allocation.

### F02 — P1: Thiếu thông tin liên hệ/yêu cầu của khách trên trang chi tiết

- **Ca C06, S16.** Nhập điện thoại và ghi chú chế độ ăn khi đặt chỗ. Customer thấy “No phone number provided”; Staff thấy điện thoại/email trống và “No additional notes.”. Customer vẫn đọc được ghi chú.
- Đối chiếu SQL: điện thoại và ghi chú **đã được lưu trong Operations**. Booking GET có note nhưng thiếu contactPhone; Operations GET thiếu contactPhone, email và note. Không phải lỗi nhập form hoặc chưa lưu dữ liệu.
- Nguồn: [bookingResponse](../../booking-service/src/booking/types.ts#L17), [reservationDto](../../operations-service/src/operations/domain.ts#L48); khi sửa cần giữ đầy đủ mapping trong [Operations API client](../../web-client/src/api/operations.ts).
- [Ảnh Customer](./system-test-2026-11-21/customer-contact.png), [ảnh Staff](./system-test-2026-11-21/staff-guest-details.png). Ghi chú chế độ ăn không được bỏ mất trên luồng vận hành.

### F03 — P2: Thống kê không giải thích đủ tổng số đơn

- **Ca M15.** Có một đơn REJECTED ở ngày kiểm thử; tổng bao gồm đơn này nhưng response/chart không có nhóm Declined.
- [stats](../../operations-service/src/operations/reservation.service.ts#L33) không đếm REJECTED/SEATED; [StatisticsPage](../../web-client/src/pages/manager/StatisticsPage.tsx#L80) dùng 0 khi thiếu seated. Ca thực tế đã chứng minh thiếu REJECTED; nhận định về SEATED dựa trên source, không giả là đã có khách SEATED trên UI live.
- Đây là khoảng trống giữa màn hình thống kê và nghiệp vụ. Contract hiện tại chỉ liệt kê các counter này là tùy chọn và chưa có rejected/seated; cần cập nhật thống nhất contract/API/UI khi sửa.

### F04 — P2: Lỗi tải danh sách bị trình bày thành danh sách rỗng

- **Ca C22, S15.** Trả 503 có kiểm soát cho API list của My reservations/Reservations. UI hiện “No reservations found” / “No matching reservations”, không có lỗi hoặc retry.
- Nguồn: [MyBookingsPage catch](../../web-client/src/pages/customer/MyBookingsPage.tsx#L43), [ReservationsPage catch](../../web-client/src/pages/staff/ReservationsPage.tsx#L122).
- Mong đợi: phân biệt lỗi tải với không có dữ liệu; có thao tác thử lại. 503 này được inject trong browser test, không phải báo rằng backend đang tự lỗi. Notification list/preferences đã xử lý lỗi đúng.

### F05 — P2: Xóa số điện thoại hồ sơ không được lưu

- **Ca C25.** Mở Account details, xóa điện thoại rồi Save changes; PATCH 200 nhưng GET vẫn trả số cũ.
- [ProfilePage](../../web-client/src/pages/auth/ProfilePage.tsx#L26) biến chuỗi rỗng thành undefined nên payload không gửi thay đổi. Mong đợi: lưu ý định xóa bằng giá trị rỗng được contract chấp nhận, hoặc giải thích rõ nếu chính sách không cho xóa.

### F06 — P2: Thiếu nút hủy booking đang REQUESTED cho nhân viên

- **Ca S17.** Booking REQUESTED chỉ có Confirm/Decline, không có Cancel reservation. Backend cho phép Staff/Manager hủy REQUESTED trước cutoff và integration test đã qua.
- Nguồn: [action panel](../../web-client/src/pages/staff/StaffReservationDetailPage.tsx#L225). [Flow F](../TESTING.md) mô tả hủy REQUESTED/CONFIRMED. Decline tạo REJECTED nên không tương đương Cancel.

## Chức năng đã hoạt động

- **Guest:** catalog/areas/slots, availability 10/12 người, mobile menu/Escape/focus, giữ thông tin đặt chỗ khi yêu cầu đăng nhập, chặn mật khẩu sai, 404.
- **Customer:** đăng ký/đăng nhập, chặn trùng email/nâng quyền, cập nhật hồ sơ có giá trị, tạo booking, idempotency, xem/lọc/phân trang booking cá nhân, cách ly khách khác, tải ICS/link lịch, hủy REQUESTED/CONFIRMED, theo dõi command/history, mark-read/read-all và bốn cấu hình email/in-app.
- **Staff:** landing đúng vai trò, giới hạn quyền quản trị, lọc ngày/ca/trạng thái, xác nhận có chọn chỗ, phòng P01/10 và P02/12, chặn hết chỗ/trùng bàn/sai sức chứa/sai version/sai trạng thái, từ chối có lý do, hủy CONFIRMED, đọc history và giữ ngữ cảnh Back.
- **Manager:** landing/tabs, tạo nhân viên, phân trang, khóa/mở khóa tài khoản qua UI, tạo/sửa/bật-tắt khu vực/bàn, chặn tắt khu vực có bàn active, chặn đổi bàn/ca đang có reservation, kiểm tra thời gian ca sai, lưu lại cấu hình ca hợp lệ không thay đổi dữ liệu, Dashboard khớp tổng/các counter đang cung cấp.
- **Bảo vệ truy cập:** JWT sai, role sai, owner sai, mass assignment, refresh rotation/reuse/logout/đổi mật khẩu/khóa tài khoản; chặn vô hiệu hóa manager cuối cùng được kiểm tra trong Auth integration riêng.

## Kiểm thử tự động

| Thành phần | Bộ test đầy đủ nhất | Kết quả |
| --- | --- | --- |
| Auth | PostgreSQL thật, tài khoản/JWT/RBAC/session/migration | 12/12 |
| Booking | Unit + PostgreSQL/RabbitMQ riêng | 21 + 21 = 42/42 |
| Operations | Unit + PostgreSQL/RabbitMQ riêng, Clock kiểm soát | 12 + 16 = 28/28 |
| Tracking | Unit + integration có broker thật + Gateway | 6 + 5 + 4 = 15/15 |
| Notification | Unit + integration có broker thật + Gateway | 6 + 6 + 5 = 17/17 |
| Gateway | JWT/proxy/CORS/rate limit/contracts | 21/21 |
| Web | Session refresh, counts, notification errors/pagination, calendar, navigation, table eligibility | 15/15 |
| Infrastructure | Config + broker topology/ACL/retry/DLQ trên vhost test | 11 + 9 = 20/20 |

Tổng 170 lấy bộ observer integration có RUN_BROKER_TESTS=true thay cho lần mặc định; không cộng trùng hai lần chạy. Build tất cả repo đã qua. Check/typecheck/lint của Gateway, Tracking, Notification, Booking, Operations đã qua theo lệnh trong JSON. Web lint exit 0 nhưng còn 56 warning; web build cảnh báo bundle khoảng 572 kB. **Auth npm run check exit 1 do Prettier ở 60 tệp**; tsc trước đó, build và 12 test chức năng đều qua. Không format hàng loạt trong đợt audit này.

Ca giới hạn giờ check-in, seat, complete, no-show, cutoff hủy; race transaction thật; duplicate/out-of-order/gap; inbox/outbox rollback, mandatory return và broker restart/outage đã kiểm tra trong các bộ riêng. **Chưa chạy trọn chuỗi UI live REQUESTED → CONFIRMED → CHECKED_IN → SEATED → COMPLETED trong cửa sổ giờ thật.** Không đổi giờ máy/cấu hình nhà hàng để ép các bước này; kết quả tích hợp với Clock được phân biệt với UI live.

## Phục hồi trên stack local thật

| Ca | Can thiệp | Kết quả thực tế |
| --- | --- | --- |
| REC01 | Tracking outage preserves Booking/Notification and drains durable history backlog | PASS: {"bookingId":"e7c397f9-ba0b-4e65-a288-472ea61e8de1","backlog":3,"versions":[1,2,3]} |
| REC02 | Notification outage leaves Booking/Tracking available and resumes without duplicate notices | PASS: {"bookingId":"b286e26c-a888-4c17-b598-6a4fcbfbe687","backlog":3,"trackingVersion":3,"uniqueNotices":3} |
| REC03 | SMTP outage keeps reservation/in-app state, retries once Mailpit returns and delivers real email | PASS: {"bookingId":"b12ce01d-1088-4d72-b5c4-0970439fb842","inAppPersisted":true,"delivery":"RETRY -> SENT","mailpitVerified":true} |

Các service đã được khởi động lại sau từng ca; không dừng RabbitMQ/PostgreSQL live. Platform smoke trước đó qua với Auth thật, owner/RBAC/idempotency, ba trạng thái, ba email Mailpit, TLS và cô lập tài khoản DB/MQ.

## Kết quả từng ca

Đây là kết quả thực thi, không chỉ checklist mong đợi. M10 và A03 ban đầu có lỗi selector/ngữ cảnh của test; đã sửa test, chạy lại thành công, không tính chúng là lỗi sản phẩm. Các ca API được ghi riêng thay vì khẳng định tất cả là click UI.

| ID | Vai trò | Cách kiểm tra | Chức năng | Kết quả |
| --- | --- | --- | --- | --- |
| G01 | Guest | UI (+ API where relevant) | Restaurant, active dining areas and dining times load | PASS |
| G02 | Guest | UI (+ API where relevant) | Availability for ten and twelve guests uses real private rooms | PASS |
| G03 | Guest | UI (+ API where relevant) | Mobile menu links, Escape and focus restoration | PASS |
| G04 | Guest | UI (+ API where relevant) | Protected reservation preserves date, time and party size through sign-in | PASS |
| G05 | Guest | UI (+ API where relevant) | Wrong password cannot establish a session | PASS |
| G06 | Guest | UI (+ API where relevant) | Unknown URL has a usable 404 page | PASS |
| M01 | Manager | UI (+ API where relevant) | Real Manager login opens Dashboard and seven direct tabs | PASS |
| M02 | Manager | UI (+ API where relevant) | Create Staff account through UI | PASS |
| M03 | Manager | UI (+ API where relevant) | Duplicate Staff email is rejected, staff pagination works | PASS |
| M04 | Manager | UI (+ API where relevant) | Create a dining area through UI | PASS |
| M05 | Manager | UI (+ API where relevant) | Rename and close/reopen an empty area persists after refresh | PASS |
| M06 | Manager | UI (+ API where relevant) | Create a table, choose dining area and capacity through UI | PASS |
| M07 | Manager | UI (+ API where relevant) | Edit, deactivate and reactivate a free table through UI | PASS |
| M08 | Manager | API / integration evidence | Area with active tables cannot be deactivated | PASS |
| M09 | Manager | API / integration evidence | Invalid table capacity, unknown area and duplicate identifiers are rejected | PASS |
| M10 | Manager | UI (+ API where relevant) | Retest: invalid dining hours rejected; unchanged valid configuration saves through UI | PASS |
| M11 | Manager | API / integration evidence | Unsupported dining code and duplicate seeded code cannot be created | PASS |
| C01 | Customer | UI (+ API where relevant) | Register through UI receives Customer role and can request reservations | PASS |
| C02 | Customer | API / integration evidence | Registration rejects duplicate email and attempted role escalation | PASS |
| C03 | Customer | UI (+ API where relevant) | Edit profile name and phone, refresh reads persisted values | PASS |
| C04 | Customer | UI (+ API where relevant) | Customer is denied Staff/Manager UI and management APIs | PASS |
| C05 | Customer | UI (+ API where relevant) | Submit a four-person reservation with phone and dietary request via UI | PASS |
| C06 | Customer | UI (+ API where relevant) | Reservation detail retains the entered contact phone and note | FAIL — xem F01–F06 |
| C07 | Customer | UI (+ API where relevant) | Google Calendar link and downloaded ICS preserve date/time and reservation ID | PASS |
| C08 | Customer | API / integration evidence | Requested state appears in Tracking, in-app notifications and actual Mailpit email | PASS |
| C09 | Other Customer | UI (+ API where relevant) | Another customer cannot read, track, cancel or read commands for the owner booking | PASS |
| C10 | Customer | API / integration evidence | Idempotency replay keeps one booking; changed payload with same key conflicts | PASS |
| C11 | Customer | API / integration evidence | Invalid party size, malformed slot and forged identity are rejected | PASS |
| S01 | Staff | UI (+ API where relevant) | Staff logs in directly to Reservations with no Manager navigation | PASS |
| S02 | Staff | UI (+ API where relevant) | Dining date, time and status filtering persists on refresh | PASS |
| S03 | Staff | UI (+ API where relevant) | Confirm requires explicit selection and Staff assigns the QA table via UI | PASS |
| S04 | Staff | API / integration evidence | Confirmed state propagates to Booking, Tracking and confirmation email | PASS |
| S05 | Staff | UI (+ API where relevant) | Confirm ten guests offers P01/P02 and twelve guests offers only P02 | PASS |
| S06 | Staff | UI (+ API where relevant) | Occupied rooms are excluded and no suitable seating disables confirmation | PASS |
| S07 | Staff | UI (+ API where relevant) | Staff decline requires a reason and persists REJECTED with history | PASS |
| S08 | Staff | API / integration evidence | Stale version, too-small table and invalid state transitions do not change state | PASS |
| S09 | Staff | API / integration evidence | Future check-in/no-show are blocked by real time rules | PASS |
| S10 | Staff | API / integration evidence | Competing confirmations for one table/slot: one success, one conflict | PASS |
| S11 | Staff | UI (+ API where relevant) | Staff can cancel a future reservation with version and reason through UI | PASS |
| S12 | Staff / Manager operator | UI (+ API where relevant) | Table plan after the filtered API response finishes preserves confirmed occupancy | FAIL — xem F01–F06 |
| S13 | Staff | UI (+ API where relevant) | Detail Back link keeps the list date and dining time | PASS |
| S14 | Staff | API / integration evidence | Staff can read customer history but cannot use the owner cancellation endpoint | PASS |
| M12 | Manager | API / integration evidence | Allocated table cannot be disabled, resized or moved | PASS |
| M13 | Manager | API / integration evidence | Dining time with future reservations cannot be changed or closed | PASS |
| M14 | Manager | UI (+ API where relevant) | Dashboard total and API summary agree with reservations on selected date | PASS |
| M15 | Manager | UI (+ API where relevant) | Statistics accounts for declined reservations rather than leaving totals unexplained | FAIL — xem F01–F06 |
| C12 | Customer | UI (+ API where relevant) | Customer cancellation UI resolves ACCEPTED and releases the assigned table | PASS |
| C13 | Customer | API / integration evidence | Three lifecycle states, versions, notifications and emails match the owner | PASS |
| C14 | Customer | API / integration evidence | Owner can cancel while REQUESTED without a prior table assignment | PASS |
| C15 | Customer | UI (+ API where relevant) | Notification mark-one/read-all persists after reload and changes unread count | PASS |
| C16 | Other Customer | API / integration evidence | Other owner cannot mark the customer notification as read | PASS |
| C17 | Customer | UI (+ API where relevant) | Preferences persist through UI Save and reload: email off/in-app on | PASS |
| C18 | Customer | UI (+ API where relevant) | Email-only preference sends real email and hides the in-app event | PASS |
| C19 | Customer | UI (+ API where relevant) | Both channels disabled still lets Booking/Tracking process reservations | PASS |
| C20 | Customer | UI; controlled 503 / real retry | Notification load error is displayed with retry, without fabricated data | PASS |
| C21 | Customer | UI (+ API where relevant) | My reservations filtering and pagination show only owned bookings | PASS |
| N01 | Manager | UI (+ API where relevant) | Desktop/tablet/mobile workspace navigation fits and active tabs remain clear | PASS |
| A01 | Customer | API / integration evidence | Profile cannot mass-assign role or change read-only email | PASS |
| A02 | Other Customer | UI (+ API where relevant) | Password UI rejects mismatch and wrong current password, then persists a valid change | PASS |
| A03 | Manager and Staff | UI (+ API where relevant) | Retest: lock/unlock Staff through UI and authenticate with a fresh browser session | PASS |
| A04 | Customer | UI (+ API where relevant) | Sign out clears session and protected navigation requests sign-in again | PASS |
| N02 | All roles | UI (+ API where relevant) | No uncaught browser runtime exceptions occurred | PASS |
| S16 | Manager operating Reservations | UI (+ API where relevant) | Staff reservation detail shows persisted phone and dietary notes | FAIL — xem F01–F06 |
| S15 | Manager operating Reservations | UI; controlled 503 / real retry | Reservation-list API failure is distinguishable from an empty restaurant | FAIL — xem F01–F06 |
| C22 | Customer | UI; controlled 503 / real retry | My reservations API failure is distinguishable from having no reservations | FAIL — xem F01–F06 |
| C25 | Customer | UI (+ API where relevant) | Clearing a saved phone number through the profile UI persists | FAIL — xem F01–F06 |
| C24 | Customer | UI; controlled 503 / real retry | Preferences load failure shows an error and does not permit saving fabricated defaults | PASS |
| C23 | Customer | UI; controlled 503 / real retry | Failed booking submission keeps the form and real retry creates one request | PASS |
| S17 | Manager operating Reservations | UI (+ API where relevant) | Requested reservation offers the documented Staff cancellation action | FAIL — xem F01–F06 |
| REC01 | Customer / Manager / Infrastructure | Live service outage + API/MQ/SMTP | Tracking outage preserves Booking/Notification and drains durable history backlog | PASS |
| REC02 | Customer / Manager / Infrastructure | Live service outage + API/MQ/SMTP | Notification outage leaves Booking/Tracking available and resumes without duplicate notices | PASS |
| REC03 | Customer / Manager / Infrastructure | Live service outage + API/MQ/SMTP | SMTP outage keeps reservation/in-app state, retries once Mailpit returns and delivers real email | PASS |

## Hoàn trả dữ liệu và giới hạn

- Đối chiếu 23 booking của đợt audit: 22 CANCELLED, 1 REJECTED; **0 reservation đang hoạt động, 0 allocation chưa giải phóng**. Các khu vực/bàn QA được vô hiệu hóa; tài khoản Staff thử được khóa lại. Dữ liệu lịch sử thử được giữ để đối chiếu, không xóa volume hoặc sửa booking người dùng.
- Các queue Operations/Booking/Tracking/Notification đều có consumer, ready=0, unacknowledged=0 sau phục hồi/cleanup; health và topology được kiểm tra lại.
- Đây là kiểm thử chức năng local theo tài liệu hiện có; không thay thế bằng mock toàn bộ backend. Chỉ các ca lỗi UI nêu rõ mới dùng 503 có kiểm soát.
- Nhãn nút thêm bàn đang là **Created table** ở [TablesManagementPage](../../web-client/src/pages/manager/TablesManagementPage.tsx#L317), nên đổi thành **Create table**; thao tác tạo bàn vẫn thành công.
- Cần bổ sung các ca hồi quy cho F01–F06 khi sửa; các bộ test tự động hiện qua nhưng chưa phát hiện các sai lệch UI/API này.
