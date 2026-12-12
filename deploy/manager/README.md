# DinnerDeserve: manager dùng Supabase cho toàn bộ database

Bộ chạy dùng image đã có, Docker Desktop/Engine và Compose v2. Auth, Booking, Operations, Tracking, Notification và Payment đều kết nối PostgreSQL trên Supabase. Bộ Compose không tạo PostgreSQL local. Booking dùng cổng nội bộ 3002, Tracking dùng 3004.

1. Copy `settings.env.example` thành `settings.env` nếu chưa có. Bản PRIVATE đã điền đủ URI Supabase của cả sáu service và hai URI migrator bạn cung cấp.
2. Điền đủ sáu URI service và hai URI migrator của Tracking/Notification, lấy từ Supabase Connect → Direct hoặc Session pooler cổng 5432. Password trong URI phải được URL-encode. Không dùng Transaction pooler 6543 hoặc API key.
3. Runtime và migrator của mỗi observer dùng login khác nhau trong cùng project. Các role/schema phải được provision trước. Auth dùng schema public; Operations, Tracking và Notification dùng schema cùng tên; Booking và Payment mặc định booking/payment.
4. Đường dẫn CA riêng có thể điền qua các biến `*_DB_SSL_CA_PATH`, tương đối với thư mục này. Để trống dùng CA bundle của môi trường Docker. TLS luôn xác minh certificate và hostname.
5. Chạy trên Windows:

```powershell
powershell -ExecutionPolicy Bypass -File .\run.ps1
```

Linux/macOS:

```sh
sh run.sh
```

Script kiểm tra URI/CA trước, dùng image setup để tạo khóa JWT và cấu hình RabbitMQ, sau đó áp dụng toàn bộ URI Supabase và Compose mới. `compose.supabase.yaml` là bản cấu hình chuẩn để khôi phục sau bước setup của image cũ. Thiếu Auth hoặc URI nào khác thì dừng trước khi sửa runtime và trước khi khởi động service.

Web: http://127.0.0.1:5174. Gateway: http://127.0.0.1:8081. Mailpit: http://127.0.0.1:8025. RabbitMQ Management: http://127.0.0.1:15672. Cổng HTTP của các service chỉ nằm trong Docker network.

Manager dùng email trong settings. Password để trống được image setup sinh một lần; xem riêng trong runtime/platform/settings.env. Các tài khoản đã có không bị đổi mật khẩu hay nâng quyền tự động. Không tự seed bàn demo vào Supabase. Nếu database trống, tạo nhà hàng, khu vực, ca và bàn qua giao diện quản lý.

`settings.env` và `runtime/` chứa thông tin riêng tư; giữ ngoài Git. Không đưa các file này vào image. Giữ runtime khi khởi động lại để tái sử dụng key và mật khẩu broker. Khi đổi URI hoặc cổng, sửa settings và chạy lại run.ps1/run.sh.

```powershell
.\run.ps1 -Action status
.\run.ps1 -Action logs
.\run.ps1 -Action stop
```

Gói này không sao chép dữ liệu từ DB local lên Supabase, không xóa volume cũ và không thay đổi mật khẩu trên Supabase. Các image giữ phiên bản 20261212.1; thay đổi này nằm ở cấu hình runtime và không cần push image mới. Kiểm thử toàn bộ ứng dụng vẫn cần Docker Engine đang chạy.
