# Flow kiểm thử toàn bộ hệ thống

Áp dụng cho stack local trong [PLATFORM.md](./PLATFORM.md): web-client, Gateway, Auth, Booking, Operations, Tracking, Notification, RabbitMQ, PostgreSQL và Mailpit. Đây là kịch bản và kết quả mong đợi để chạy lại; không phải biên bản xác nhận các bước đã được người đọc thực hiện.

## Flow UI nhanh với giao diện tiếng Anh

Dùng các profile trình duyệt riêng cho **Manager**, **Staff**, **Customer**; thêm một Customer khác để kiểm tra quyền sở hữu. Không dùng các tab cùng profile để đăng nhập các vai trò khác nhau.

1. Manager đăng nhập bằng `BOOTSTRAP_MANAGER_EMAIL` / `BOOTSTRAP_MANAGER_PASSWORD` trong [settings.env](./generated/platform/settings.env), vào thẳng **Dashboard**. Chọn tab **Staff → Add staff member** để tạo Staff. Các tab workspace luôn hiện trên desktop; mobile mở menu **Workspace**. **Visit website / Open workspace** chuyển qua lại giữa trang khách và khu vực làm việc.
2. Customer chọn **Create account**, tạo tài khoản rồi quay về **Home**. Chọn **Check availability**, ngày mai, **Dinner**, **4 guests**; bấm nút kiểm tra trong form rồi **Continue to reservation**.
3. Customer điền thông tin, bấm **Send reservation request**, ghi lại booking reference. Mong đợi **Processing request** thoáng qua rồi **Pending confirmation** (`REQUESTED v1`); lúc này chưa có bàn được xác nhận.
4. Staff đăng nhập vào thẳng **Reservations**, chọn đúng ngày đã đặt và **Dinner**, bấm **Refresh**, mở booking. Bấm **Confirm reservation**, chọn bàn/phòng đủ chỗ còn trống, ví dụ T02 cho 4 người, rồi xác nhận. Nút xác nhận chỉ bật sau khi chọn. Mong đợi **Confirmed** (`CONFIRMED v2`) và table ID. **Back to reservations** giữ nguyên bộ lọc; F5 vẫn giữ ngày/ca/trạng thái/view/page trong URL.
5. Customer mở **My reservations**, chi tiết booking và **Reservation history** để đối chiếu. Mở **Notifications** và [Mailpit](http://127.0.0.1:8025) để xem thông báo/email đúng booking, đúng người nhận. Muốn xem đủ email từng trạng thái thì đợi email xuất hiện trước khi chuyển bước tiếp.
6. Customer bấm **Request cancellation**, nhập lý do, bấm **Send cancellation request**. Với booking ngày mai, mong đợi command **ACCEPTED**, booking **Cancelled** (`CANCELLED v3`), history đủ ba trạng thái. `PENDING` chỉ là đang xử lý yêu cầu hủy.
7. Manager chọn tab **Dashboard / Statistics**, chọn cùng ngày của booking rồi làm mới. Không bấm **Today** nếu booking thuộc ngày mai. Kiểm tra số lượng/trạng thái; xem lưu ý về `seated` ở cuối tài liệu.

Kiểm tra nhóm đông bằng hai booking riêng: **10 guests** chỉ hiển thị P01 (10 chỗ), P02 (12 chỗ) khi còn trống; **12 guests** chỉ hiển thị P02. Sau khi xác nhận P01, booking khác cùng ca không còn được chọn P01, kể cả khi danh sách đang lọc chỉ các đơn chờ. Nếu cả hai phòng đã được phân, hộp thoại báo không còn chỗ phù hợp và không cho xác nhận. Hủy booking trước cutoff để giải phóng phòng. Nếu API lỗi, dùng **Try again**; không hiển thị lựa chọn giả. Có thể quản lý thực tế tại tab **Tables & rooms** và **Dining areas**.

Mỗi nhánh sau cần một booking riêng:

| Nhánh | Thao tác trên UI | Kết quả |
| --- | --- | --- |
| Từ chối | Staff bấm **Decline reservation**, nhập lý do rồi xác nhận | `REQUESTED → REJECTED`; UI **Declined** |
| Phục vụ đầy đủ | **Confirm reservation → Check in guests → Seat guests → Complete reservation** | `REQUESTED → CONFIRMED → CHECKED_IN → SEATED → COMPLETED` |
| Không đến | Confirm trước giờ ca; sau thời gian chờ bấm **No-show** | `CONFIRMED → NO_SHOW` |
| Hủy quá hạn | Customer gửi yêu cầu hủy trong vòng 120 phút trước giờ ca | Command `REJECTED`; booking vẫn `CONFIRMED` |

Theo giờ mặc định của nhà hàng: ca tối 18:00, check-in từ **17:30 đến 18:15** (gồm hai biên), no-show **sau 18:15**, hủy **trước 16:00**. Booking ngày mai không check-in được ngay hôm nay. Các bước thời gian chi tiết nằm ở phần 5; test tự động với Clock giả nằm ở phần 9.

Kiểm tra thêm: mở menu tài khoản → **Account details** để sửa hồ sơ/đổi mật khẩu, **Notification preferences** để bật/tắt email và in-app rồi lưu/F5; **Mark as read / Mark all as read** để xác minh lưu trạng thái; Customer thứ hai mở booking của Customer thứ nhất phải bị từ chối; hai booking cùng dining time không được cùng xác nhận vào một bàn. Khi chưa đăng nhập, chọn ngày/ca/số khách rồi tiếp tục đặt chỗ: đăng nhập hoặc chuyển sang đăng ký phải giữ nguyên các giá trị đó. Customer đăng nhập trực tiếp vào **My reservations**.

Kiểm tra nhanh xuyên hệ thống từ thư mục Infrastructure: `npm run platform:check`, sau đó `npm run platform:smoke`. Smoke tạo và giữ dữ liệu test, nên chạy riêng với đợt test UI.

## 1. Chuẩn bị

Từ thư mục Infrastructure:

```powershell
# Nếu stack chưa chạy:
npm run platform:up
# Kiểm tra trước khi test:
npm run platform:check
npm run check
```

Mong đợi: 10 container healthy; topology có 3 exchange, 12 queue, 14 binding. Migration/provisioning job đã thoát code 0 là bình thường.

| Nơi kiểm tra | Địa chỉ / nguồn tài khoản |
| --- | --- |
| Web | http://127.0.0.1:5174 |
| API qua web | http://127.0.0.1:5174/api |
| Gateway trực tiếp | http://127.0.0.1:8081/api |
| Email demo | http://127.0.0.1:8025 |
| RabbitMQ Manager | http://127.0.0.1:15672; `RABBITMQ_ADMIN_USER/PASSWORD` trong [.env](./.env) |
| Manager ứng dụng | `BOOTSTRAP_MANAGER_EMAIL/PASSWORD` trong [settings.env](./generated/platform/settings.env) |

Chuẩn bị bốn phiên trình duyệt độc lập: **M** = MANAGER, **S** = STAFF, **C1/C2** = hai CUSTOMER. Dùng profile trình duyệt hoặc các trình duyệt khác nhau. Các tab cùng profile dùng chung localStorage/cookie, không tách được bốn tài khoản.

1. M đăng nhập bằng manager local, chọn tab **Staff**, tạo S với email mới và mật khẩu ít nhất 8 ký tự.
2. C1 và C2 đăng ký trên `/register`, dùng email mới cho mỗi đợt, ví dụ `qa-c1-<mã-đợt>@restaurant.test`.
3. S đăng nhập. Giữ một danh sách email/mật khẩu test để dùng xuyên suốt các bước.
4. Gọi **D** là ngày mai, **SLOT** là ca tối của D. Mặc định ca trưa 11:30–13:00, ca tối 18:00–19:30, múi giờ `Asia/Ho_Chi_Minh`.
5. Tạo dữ liệu quản trị ở bước 3 bên dưới trước các booking nếu muốn thử thay đổi cấu hình ca. Hoàn trả cấu hình trước khi chạy nghiệp vụ.

Chạy `npm run platform:smoke` riêng để kiểm tra nhanh luồng xuyên hệ thống. Script tạo tài khoản/booking test và giữ dữ liệu, có thể tạo email trong Mailpit. Không chạy đồng thời với đợt test UI dày đặc: Gateway giới hạn mặc định 10 request auth/phút và 100 request/phút theo IP; gặp 429 thì chờ cửa sổ giới hạn, không coi là lỗi booking.

## 2. Auth, hồ sơ và phân quyền

| Mã | Thao tác | Kết quả mong đợi |
| --- | --- | --- |
| AUTH-01 | Khách chưa đăng nhập mở `/bookings/new` | Chuyển sang đăng nhập; đăng nhập xong tiếp tục luồng được yêu cầu. |
| AUTH-02 | Đăng ký C1/C2, thử email sai, mật khẩu dưới 8 ký tự, email trùng | Hợp lệ tạo CUSTOMER; dữ liệu sai bị chặn/400, email trùng bị từ chối. Body không được tự gán MANAGER/STAFF. |
| AUTH-03 | Đăng nhập đúng/sai mật khẩu | Đúng vào được ứng dụng; sai không tạo phiên hợp lệ. |
| AUTH-04 | Vào **Account** `/account`, sửa họ tên/điện thoại rồi F5 | Giá trị được lưu thật và đọc lại; email không đổi qua API sửa hồ sơ. |
| AUTH-05 | C1 mở `/staff/reservations`, S mở `/manager/tables` | UI báo không có quyền; gọi API tương ứng bằng token đó trả 403. |
| AUTH-06 | F5 trang cần đăng nhập; thử phiên hết access token | Phiên hợp lệ được khôi phục. Access token hết hạn, refresh cookie còn hợp lệ thì refresh và retry; không chuyển tài khoản, không lặp refresh vô hạn. |
| AUTH-07 | Cuối đợt: C2 đổi mật khẩu, thử mật khẩu hiện tại sai rồi đúng | Sai bị từ chối; đúng thì mật khẩu cũ không đăng nhập được, mật khẩu mới dùng được, refresh session cũ bị thu hồi. |
| AUTH-08 | Đăng xuất, mở lại trang bảo vệ | UI yêu cầu đăng nhập; cookie refresh của phiên đã logout không dùng lại được. |
| AUTH-09 | Cuối đợt: M khóa S; S thử login/refresh; M mở khóa rồi S login lại | Khi khóa, login/refresh và API Auth của S bị từ chối. Mở khóa cho phép login mới. |
| AUTH-10 | M thử vô hiệu hóa manager hoạt động cuối cùng bằng API status | 409 `LAST_MANAGER`; vẫn còn manager hoạt động. |

Resource service xác minh JWT tại chỗ. Access token đã cấp có thể còn dùng được ở Booking/Operations/Tracking/Notification tới khi hết hạn, mặc định tối đa 15 phút, dù tài khoản vừa bị khóa/đổi mật khẩu/logout. Không lấy việc token cũ vẫn gọi được resource API ngay lập tức làm tiêu chí test thu hồi refresh thất bại. Auth kiểm tra trạng thái tài khoản ở các API bảo vệ của chính nó.

## 3. Chức năng quản trị của MANAGER

Thử trên mã khu vực/bàn mới của đợt test, tránh thay đổi bàn seed đang dùng cho smoke.

| Mã | Thao tác | Kết quả mong đợi |
| --- | --- | --- |
| ADM-01 | `/manager/staff`: xem danh sách, phân trang, tạo S, thử email trùng | Danh sách/total đúng; tài khoản mới luôn là STAFF; email trùng bị từ chối. |
| ADM-02 | `/manager/areas`: thêm khu vực `qa-<đợt>`, sửa tên, bật/tắt | Lưu được và F5 vẫn giữ giá trị. |
| ADM-03 | `/manager/tables`: thêm bàn `QA-<đợt>` trong khu vực mới, đổi tên/sức chứa/khu vực, khóa/mở bàn | API và UI phản ánh cấu hình mới. Bàn không active hoặc khu vực không active không được dùng để confirm. |
| ADM-04 | Tắt khu vực vẫn còn bàn active | 409 `AREA_HAS_ACTIVE_TABLES`; tắt các bàn con trước rồi mới tắt khu vực. |
| ADM-05 | Khi đã có booking CONFIRMED còn hiệu lực, thử khóa/đổi sức chứa/chuyển khu vực bàn đó | Bị từ chối với 409 `TABLE_HAS_RESERVATIONS`; không làm hỏng phân bàn hiện có. |
| ADM-06 | `/manager/slots`: xem/sửa giờ, bật/tắt ca chưa có reservation đang hoạt động; sau đó phục hồi | Giờ bắt đầu nhỏ hơn giờ kết thúc, trong cùng ngày; cấu hình được lưu. |
| ADM-07 | Thử giờ sai, end trước start, mã ca `morning`, mã `lunch`/`dinner` đã tồn tại | Dữ liệu sai/mã ngoài V2 bị từ chối; mã trùng không tạo thêm bản ghi. V2 chỉ hỗ trợ `lunch` và `dinner`. |
| ADM-08 | Thử đổi giờ/tắt ca có REQUESTED/CONFIRMED/CHECKED_IN/SEATED hiện tại hoặc tương lai | 409 `SLOT_HAS_RESERVATIONS`; không sửa cấu hình dưới reservation đang hoạt động. |
| ADM-09 | `/manager/dashboard` và `/manager/statistics`: chọn đúng ngày D, bấm làm mới sau từng nhánh nghiệp vụ | Tổng đơn và các trường trạng thái do API cung cấp khớp danh sách reservation của ngày D. Không trộn số liệu hôm nay với đơn ngày mai. |

Các API quản trị hiện là thêm/xem/sửa/bật-tắt, không có DELETE vật lý. Hai ca đã được seed, nên ca kiểm thử **tạo mới thành công** cấu hình ca cần database test còn thiếu mã tương ứng; bộ integration Operations xử lý bằng fixture riêng.

## 4. Luồng chính có thể test ngay: đặt → xác nhận → hủy

### Booking A — 4 khách, ngày D, ca tối

| Bước | Vai trò / màn hình | Thao tác | Kết quả mong đợi |
| --- | --- | --- | --- |
| 1 | Khách vãng lai / trang chủ | Xem nhà hàng, khu vực; tìm bàn theo D/ca tối/4 khách | API catalog/availability hoạt động. Tìm bàn chỉ tham khảo, chưa giữ chỗ. |
| 2 | C1 / `/bookings/new` | Chọn D, ca tối, 4 khách, ghi chú, gửi | POST trả **202/QUEUED** và bookingId. Sau xử lý có **REQUESTED v1**. QUEUED có thể thoáng qua rất nhanh. |
| 3 | C1 / chi tiết và `/bookings` | Ghi bookingId A; thử lọc trạng thái/phân trang/F5 | Chỉ thấy booking thuộc C1; trạng thái được cập nhật. Tracking có REQUESTED phiên bản 1. |
| 4 | S / `/staff/reservations` | Chọn **ngày D, ca tối**, bấm làm mới; mở A | Thấy A ở REQUESTED v1. Mặc định màn hình này là hôm nay/ca trưa nên cần đổi bộ lọc. |
| 5 | S / chi tiết | **Confirm reservation**, chọn bàn active đủ sức chứa, ví dụ T02 nếu còn trống | CONFIRMED v2, có tableId. C1 và Tracking cập nhật cùng trạng thái/version sau khi đồng bộ. |
| 6 | C1 / chi tiết A | Gửi yêu cầu hủy, nhập lý do | HTTP **202/PENDING** là đã nhận lệnh, chưa phải kết quả hủy. Khi hợp lệ command thành **ACCEPTED**, booking thành **CANCELLED v3**. |
| 7 | C1 / timeline, thông báo; Mailpit | Đối chiếu theo bookingId A | Timeline lần lượt v1 REQUESTED, v2 CONFIRMED, v3 CANCELLED, không gap. Thông báo thuộc C1 và email gửi tới email của C1. |
| 8 | S | Dùng một booking khác cùng D/ca tối confirm vào bàn vừa hủy | Bàn đã được giải phóng nên có thể cấp lại nếu không có allocation khác. |

Mặc định T01 có 2 chỗ, T02 có 4, T03 có 6, T04 có 4; khu **Private dining** có phòng P01 (10 chỗ), P02 (12 chỗ). Chọn theo dữ liệu thực tế nếu đã sửa seed. Chạy lại seed idempotent chỉ thêm bản ghi còn thiếu, không ghi đè cấu hình hoặc xóa reservation.

Để quan sát đủ ba email REQUESTED/CONFIRMED/CANCELLED, **đợi email của từng bước xuất hiện trong Mailpit trước khi chuyển trạng thái tiếp**. Worker có thể bỏ qua email cũ khi sự kiện mới hơn đã tới; in-app và history vẫn được lưu. Xem email theo người nhận và bookingId, không đếm tổng mailbox đã có dữ liệu từ các lần smoke.

## 5. Những nhánh nghiệp vụ còn lại

Dùng booking riêng cho mỗi nhánh; trạng thái kết thúc không quay lại REQUESTED.

| Mã | Chuỗi thao tác | Trạng thái/version cuối | Điều kiện |
| --- | --- | --- | --- |
| FLOW-B | C1 tạo B → S từ chối, có lý do | REQUESTED v1 → **REJECTED v2** | Không có bàn được cấp; lý do rỗng phải bị từ chối. |
| FLOW-C | Tạo C → confirm → khách đến/check-in → xếp chỗ/seat → hoàn tất | v1 → v2 → v3 → v4 → **COMPLETED v5** | Confirm trước giờ ca; check-in đúng cửa sổ thời gian; seat đúng bàn đã cấp. |
| FLOW-D | Tạo D → confirm → khách không đến → no-show | v1 → v2 → **NO_SHOW v3** | Confirm trước giờ ca; no-show sau thời gian chờ; chưa check-in. |
| FLOW-E | Tạo E → C1 hủy ngay khi REQUESTED | v1 → **CANCELLED v2** | Còn trước deadline hủy. |
| FLOW-F | Tạo F → S dùng thao tác hủy đơn, nhập lý do | REQUESTED/CONFIRMED → **CANCELLED**, version +1 | Deadline hủy vẫn áp dụng cho nhân viên. Đây là API transition của Operations. |
| FLOW-G | Tạo G và confirm → C1 yêu cầu hủy trong thời gian không được hủy | Command **REJECTED**; booking giữ **CONFIRMED v2** | Còn dưới hoặc đúng 120 phút tới giờ bắt đầu. Không tạo thêm lifecycle version. |
| FLOW-H | S thử complete từ REQUESTED, seat trước check-in, no-show sau check-in | 409; state/version không đổi | Kiểm tra máy trạng thái, không chỉ việc nút có hiển thị. |

**Phân biệt hai loại REJECTED:** S từ chối booking tạo trạng thái booking REJECTED; Operations từ chối một yêu cầu hủy chỉ làm command REJECTED, không đổi booking thành REJECTED và không tạo email/lifecycle mới cho việc đó.

### Khung giờ để test FLOW-C/D/G

Theo cấu hình mặc định và giờ nhà hàng:

| Quy tắc | Ca trưa 11:30 | Ca tối 18:00 |
| --- | --- | --- |
| Confirm | Trước 11:30 | Trước 18:00 |
| Hủy được | **Trước** 09:30 | **Trước** 16:00 |
| Check-in được, gồm hai biên | 11:00–11:45 | 17:30–18:15 |
| No-show được | **Sau** 11:45 | **Sau** 18:15 |

Không dùng booking ngày mai để kỳ vọng check-in ngay hôm nay. Để kiểm tra đủ các biên thời gian ngay, chạy `npm run test:integration` trong Operations: fixture dùng Clock giả và container test riêng.

COMPLETED hiện giữ allocation lịch sử trong cùng ca; không kỳ vọng bàn được cấp lại trong cùng slot chỉ vì vừa complete. CANCELLED/NO_SHOW giải phóng allocation. Sau giờ bắt đầu, ca đã đóng nên việc no-show giải phóng bàn không cho phép confirm một booking mới đã quá giờ.

## 6. Tracking, thông báo, email và preferences

| Mã | Thao tác | Kết quả mong đợi |
| --- | --- | --- |
| OBS-01 | Mỗi lần đổi trạng thái, mở timeline của booking | Có version tăng liên tiếp, state/previousState, thời gian, actor, lý do khi có. Luồng bình thường không gap. |
| OBS-02 | C2 mở đường dẫn chi tiết/timeline booking của C1 | API trả 404; không lộ booking của người khác. S/M có quyền đọc detail/status/timeline theo contract. |
| OBS-03 | C1 mở chuông thông báo và danh sách | Thông báo mới liên kết đúng đơn; badge chưa đọc khớp tổng server, không chỉ số dòng trang hiện tại. S/M không mặc định nhận thông báo của C1. |
| OBS-04 | Đọc một thông báo; chuyển tab Chưa đọc; Đọc tất cả; F5 | readAt được lưu, dòng đã đọc biến mất khỏi bộ lọc Chưa đọc, badge giảm/0, kết quả còn sau F5. |
| OBS-05 | C2 dùng ID thông báo của C1 để gọi API mark-read | 404, không sửa được thông báo của C1. |
| OBS-06 | C1 tắt Email, giữ In-app, lưu và F5; tạo booking mới | Preferences tồn tại; có thông báo in-app mới, không gửi email cho sự kiện mới đã xử lý theo tùy chọn đó. |
| OBS-07 | C1 bật Email, tắt In-app; tạo booking mới | Email có trong Mailpit, không có item in-app/badge cho sự kiện mới đó. |
| OBS-08 | Tắt cả hai; tạo và xử lý booking mới | Booking và Tracking vẫn cập nhật; không xuất hiện thông báo in-app/email cho sự kiện mới. |
| OBS-09 | Bật lại cả hai và lưu | Các sự kiện mới tiếp tục nhận cả hai kênh. Không tự phát lại hay sửa snapshot các job cũ. |
| OBS-10 | FLOW-C/D thay đổi CHECKED_IN/SEATED/COMPLETED/NO_SHOW | Có history/in-app nếu bật. Email policy hiện chỉ gửi REQUESTED, CONFIRMED, REJECTED, CANCELLED. |

Chờ vài giây cho projection; badge/danh sách thông báo polling mỗi 15 giây, có thể F5 để đọc lại. Mailpit thu email demo tại local, không phải hộp thư thật bên ngoài.

## 7. Chống trùng, xung đột và kiểm tra dữ liệu/API

Mở DevTools → Network để xem status/body; trường hợp UI chặn ngay từ form thì kiểm tra thêm API bằng công cụ API hoặc test tự động.

| Mã | Ca thử | Kết quả mong đợi |
| --- | --- | --- |
| API-01 | Replay POST booking với **cùng người, cùng Idempotency-Key, cùng payload**, kể cả đồng thời | 202, cùng bookingId và receipt; không tạo nhiều booking/history REQUESTED. Dùng Copy as fetch từ request gốc hoặc smoke. |
| API-02 | Giữ key nhưng đổi partySize/note/slotId | 409 `IDEMPOTENCY_CONFLICT`. F5 form tạo key mới không phải test replay key cũ. |
| API-03 | Bỏ key; partySize 0/13/string; ngày không tồn tại/ngày quá khứ; thêm customerId/tableId/email vào body | 400; không ghi booking/outbox một phần. |
| API-04 | Hai booking khác nhau, cùng slot; hai nhân viên cùng confirm vào một bàn | Chỉ một lần thành công; lần còn lại 409. Không có hai allocation active cùng table/slot. |
| API-05 | Sau confirm v2, replay transition dùng expectedVersion=1 | 409 `RESERVATION_VERSION_CONFLICT`; không đổi state/version lần nữa. |
| API-06 | Confirm bàn thiếu sức chứa/bị khóa/khu vực tắt; seat sai bàn | 409; bàn và trạng thái hiện tại được giữ nguyên. |
| API-07 | GET mine/list với state, page, limit; page=0/limit>100/state sai | Lọc/phân trang đúng; query không hợp lệ bị từ chối. |
| API-08 | Không có token, token sai/hết hạn, giả header nhận diện, CUSTOMER gọi API quản trị | API bảo vệ trả 401/403 thích hợp, không tin role do client tự khai. |
| API-09 | STAFF/MANAGER gọi owner cancellation/command của booking khách khác | 404. Quyền đọc booking không tự cấp quyền dùng endpoint hủy của owner. |
| API-10 | Gửi lặp cancellation khi command còn PENDING | Cùng command đang chờ; sau khi kết thúc có thể có yêu cầu mới để Operations đánh giá. UI có thể ẩn nút ở trạng thái kết thúc; smoke kiểm tra API trực tiếp. |
| API-11 | Refresh đồng thời, replay refresh cookie cũ, thiếu/sai Origin | Refresh đồng thời của client dùng một lần refresh; cookie cũ bị phát hiện reuse; Origin không tin cậy bị từ chối. |

Gap/out-of-order/duplicate eventId, rollback inbox/outbox, publisher mandatory return và retry hữu hạn dùng bộ integration riêng ở phần 9. Không cần tạo sự kiện giả trong queue ứng dụng để kiểm tra các tình huống này.

## 8. Thử khả năng phục hồi, thực hiện sau các flow bình thường

Các lệnh dưới đây chạy trong Infrastructure, chỉ tác động stack local này. Khôi phục service sau từng ca trước khi chuyển ca khác.

```powershell
$stackArgs = @(
  'compose', '--env-file', '.env', '--env-file', 'generated/platform/compose.env',
  '-f', 'compose.yaml', '-f', 'compose.dev.yaml', '-f', 'compose.platform.yaml'
)
# Ví dụ một ca; thay tên service theo bảng:
& docker @stackArgs stop tracking
# Thực hiện thao tác kiểm thử qua web, xem queue/log.
& docker @stackArgs start tracking
```

| Dừng tạm | Thao tác trong thời gian dừng | Khi khởi động lại |
| --- | --- | --- |
| `tracking` | Tạo/confirm/cancel booking; Booking/Operations và notification vẫn xử lý, timeline tạm lỗi/chậm. `tracking.lifecycle.q` tăng backlog. | History/projection bắt kịp; không lùi version hoặc lặp history cho cùng event. |
| `notification` | Đổi trạng thái booking; Tracking vẫn cập nhật, queue notification tăng; UI thông báo báo lỗi thay vì giả thành công. | Consume backlog; in-app xuất hiện; email cũ có thể được skip nếu đã có version mới hơn. |
| `mailpit` | Tạo một booking rồi giữ nguyên trạng thái | In-app vẫn được lưu; email chuyển RETRY. Sau bật Mailpit, chờ next_attempt_at, retry đầu mặc định khoảng 30 giây. Không cần gửi lại booking. |
| `rabbitmq` | Tạo booking mới | Booking vẫn có thể trả 202 nếu DB còn hoạt động; outbox giữ sự kiện, chưa có REQUESTED. Khi broker lên, các service reconnect và xử lý tiếp. |
| `auth` | Dùng access token còn hạn của phiên đã login | Resource API có thể tiếp tục xác minh JWT; login/refresh tạm không dùng được. Auth lên lại, login/refresh hoạt động. |

Có thể xem queue trên RabbitMQ Manager và log:

```powershell
& docker @stackArgs logs --tail=100 booking operations tracking notification
npm run platform:check
npm run check
```

`platform:check` thất bại trong lúc cố tình dừng service là kết quả đúng. Sau phục hồi phải healthy trở lại. Các ca database outage/rollback dùng test riêng; PostgreSQL của platform đang chứa cả năm database nên dừng nó sẽ ảnh hưởng toàn hệ thống.

Kiểm tra persistence cuối đợt: ghi lại bookingId/timeline/readAt/preferences, chạy `npm run platform:stop` rồi `npm run platform:up`, đăng nhập lại và đối chiếu. Giữ nguyên volume; không dùng reset/purge để làm sạch kết quả test.

## 9. Bộ kiểm thử tự động bổ sung

Chạy `npm ci` một lần trong repo tương ứng trước các lệnh test. Node 24.15+ nhánh 24, Docker đang hoạt động.

| Repo | Lệnh | Phạm vi |
| --- | --- | --- |
| Infrastructure | `npm test`; `npm run test:integration`; `npm run platform:smoke` | Setup/secrets, topology, ACL, shared retry/DLQ thật; E2E đủ sáu service, email Mailpit, ownership, preferences và cô lập DB. |
| Operations | `npm test`; `npm run typecheck`; `npm run test:integration` | Tự tạo PG/RabbitMQ test riêng; có Clock giả cho cutoff/check-in/no-show, tranh bàn, stale version, outage/reconnect. |
| Tracking | `npm run check`; `npm test`; `npm run test:integration`; `npm run test:gateway`; `npm run build` | Schema/config, topology, duplicate/out-of-order/gap, ownership, HTTP và Gateway. Integration mặc định dùng PGlite. |
| Notification | Các lệnh như Tracking | Inbox, preferences, read/read-all, SMTP retry/lease/stale-email, HTTP và Gateway. |
| Web-client | `npm test`; `npm run lint`; `npm run build` | Refresh concurrency, error propagation, unread pagination, calendar, type/build. Có warning frontend đã biết. |
| Booking | `npm test`; `npm run typecheck`; `npm run lint`; `npm run build` | Policy/schema/client contract. Integration cần dependencies riêng, xem dưới. |
| Gateway | `npm run check`; `npm test`; `npm run build` | JWT/RBAC, proxy, CORS, body/headers, rate limit với upstream test. |
| Auth | `npm run check`; `npm test`; `npm run build` | Auth/session/migration; `npm test` cần TEST_DATABASE_URL local có quyền CREATE DATABASE. |

Booking integration chạy từ Booking, dùng PG/RabbitMQ dev riêng ở 5544/5684/15684 và schema/vhost test tạm:

```powershell
docker compose -f compose.dev.yaml up -d --wait postgres rabbitmq
npm run test:integration
# Nếu chính bạn vừa bật chúng để test:
docker compose -f compose.dev.yaml stop postgres rabbitmq
```

Các lệnh `test:gateway` của Tracking/Notification cần Gateway đã `npm ci` và `npm run build`. `test:broker` của hai repo cần `BROKER_TEST_URL`; xem hướng dẫn riêng [Tracking](../tracking-service/README.md#test) / [Notification](../notification-service/README.md#test). Infrastructure integration đã kiểm tra chính helper topology của hai repo bằng account giới hạn quyền trên vhost tạm.

Auth cần PostgreSQL test riêng, không dùng role runtime `auth` của platform vì role đó không có CREATE DATABASE. Chạy từ Auth, ví dụ PowerShell:

```powershell
$authTestPassword = node -p "require('node:crypto').randomBytes(24).toString('hex')"
$authTestContainer = 'auth-flow-test-' + [guid]::NewGuid().ToString('N')
$previousAuthTestUrl = $env:TEST_DATABASE_URL
docker run --rm -d --name $authTestContainer -p 127.0.0.1::5432 -e "POSTGRES_PASSWORD=$authTestPassword" postgres:17-alpine
try {
  $authTestReady = $false
  for ($attempt = 0; $attempt -lt 45; $attempt++) {
    docker exec $authTestContainer pg_isready -U postgres *> $null
    if ($LASTEXITCODE -eq 0) { $authTestReady = $true; break }
    Start-Sleep -Seconds 1
  }
  if (-not $authTestReady) { throw 'PostgreSQL test chưa sẵn sàng' }
  $authTestPort = [regex]::Match((docker port $authTestContainer 5432/tcp), ':(\d+)\s*$').Groups[1].Value
  $env:TEST_DATABASE_URL = "postgresql://postgres:${authTestPassword}@127.0.0.1:${authTestPort}/postgres"
  npm test
  if ($LASTEXITCODE -ne 0) { throw 'Auth tests failed' }
} finally {
  if ($null -eq $previousAuthTestUrl) {
    Remove-Item Env:TEST_DATABASE_URL -ErrorAction SilentlyContinue
  } else { $env:TEST_DATABASE_URL = $previousAuthTestUrl }
  docker stop $authTestContainer
}
```

`npm run test:restart` trong Infrastructure restart broker chung. Chạy cuối đợt local khi muốn kiểm tra broker persistence, vì nó làm gián đoạn tạm các ứng dụng đang nối.

## 10. Checklist kết thúc và lưu kết quả

- [ ] Mỗi nhánh nghiệp vụ có bookingId riêng, đúng state/version và không trùng bàn.
- [ ] C1/C2 không đọc/sửa được dữ liệu riêng của nhau; S/M đúng quyền.
- [ ] Tracking đủ history; notification/email đúng người nhận và preferences.
- [ ] Đã thử filter/page, F5, đọc/đọc tất cả và profile/password/staff status.
- [ ] Ca phụ thuộc giờ có kết quả đúng biên, không coi check-in sớm là lỗi.
- [ ] Sau outage/restart, tất cả healthy, backlog hợp lệ được xử lý, dữ liệu cũ còn nguyên.
- [ ] Hoàn trả giờ/active ca, bàn/khu vực, preference và staff status đã thay đổi.

Ghi cho mỗi ca: `Mã test | vai trò | bookingId/commandId | thao tác | mong đợi | thực tế | pass/fail | requestId/ảnh nếu lỗi`. Khi lỗi API, ghi status/code/correlationId trong Network, không chụp hoặc chia sẻ token/cookie/password.

### Giới hạn hiện có cần tách khỏi lỗi RabbitMQ

- API summary trả đủ tám trạng thái, gồm `seated` và `rejected`; tổng các counter phải bằng `total`. Đối chiếu Dashboard/Statistics với danh sách cùng ngày, gồm cả đơn bị từ chối.
- Điện thoại/ghi chú đã nhập phải hiện lại trên chi tiết Customer; Staff/Manager được đọc thêm email, điện thoại và ghi chú của reservation qua API bảo vệ. Xóa số điện thoại hồ sơ rồi lưu/F5 phải giữ giá trị rỗng. Thông tin hồ sơ và điện thoại đặt chỗ là hai giá trị độc lập.
- Chỉ hai mã ca lunch/dinner được hỗ trợ. Link lịch hiện dùng giờ ca mặc định; khi đổi giờ ca, đối chiếu thêm lịch xuất ra.
- Email hiện là demo trong Mailpit; in-app/history có thể đầy đủ dù email phiên bản cũ bị skip theo policy.
