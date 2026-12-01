# Kế hoạch phân công & Kịch bản báo cáo đồ án — Nhóm 7 (Lớp TH1.2)

## 1. Thông tin chung
- **Đề tài**: Bus Ticket Booking System — Nền tảng đặt vé xe khách liên tỉnh Việt Nam (**ViệtBus Express**)
- **Nhóm thực hiện**: Nhóm 7 — Lớp TH1.2
- **Công nghệ sử dụng**:
  + Backend: Node.js, Express.js, SSR (EJS), AJAX (Fetch API)
  + Cơ sở dữ liệu: PostgreSQL (chạy qua Docker Compose; hỗ trợ PGlite chạy thử nhanh trên máy chưa cài Docker)
  + Giao diện: Tiếng Việt, Responsive (Bootstrap 5 cho ứng dụng chính, Tailwind CSS cho các trang tĩnh)
  + Triển khai & Quản lý mã nguồn: Docker Compose (PostgreSQL + Mailpit + App), Git

## 2. Phân công công việc theo 5 nhóm chức năng Full Stack

Mỗi thành viên phụ trách trọn vẹn từ CSDL, xử lý backend đến giao diện và chuẩn bị phần demo + thuyết trình của riêng mình.

1. **Lê Văn Long (MSSV: 2403700247) — Nhóm trưởng | Nhóm 1: Tài khoản, xác thực và bảo mật**
   - **Phạm vi chức năng**:
     + Đăng ký tài khoản, gửi email xác thực, xác thực email và gửi lại liên kết xác thực.
     + Đăng nhập, đăng xuất, quên mật khẩu và đặt lại mật khẩu qua token.
     + Hồ sơ cá nhân (cập nhật thông tin, đổi mật khẩu) và lịch sử đặt vé của khách hàng.
     + Phân quyền người dùng (guest, customer, staff, admin) và quản lý người dùng trong Admin.
     + Bảo mật chung: mã hóa mật khẩu (bcrypt), lưu session trên PostgreSQL, bảo vệ CSRF, Helmet, Rate limiting.
   - **File phụ trách chính**:
     + `src/middleware/auth.js`
     + `src/db/sessionStore.js`
     + `src/routes/auth.js`
     + `src/views/auth/*`, `src/views/account/*`, `src/views/admin/users.ejs`
   - **Nhiệm vụ nhóm trưởng**: Quản lý Git repository, gộp nhánh (merge PR), điều phối tiến độ và mở đầu/kết thúc buổi báo cáo.

2. **Hồ Thị Thúy Ngân (MSSV: 2403700269) — Nhóm 2: Danh mục vận hành và nội dung**
   - **Phạm vi chức năng**:
     + Giao diện quản trị chung (`layouts/admin.ejs`).
     + Quản lý bến xe, điểm đón/trả, tuyến đường và điểm dừng theo tuyến.
     + Khai báo sơ đồ ghế (giường nằm 2 tầng, limousine VIP, ghế ngồi) và quản lý đội xe.
     + Quản lý nội dung: tin tức, khuyến mãi, FAQ, chính sách.
     + Xây dựng các trang tĩnh bằng Tailwind CSS (`layouts/static.ejs`): Giới thiệu, Tin tức & Khuyến mãi, Chi tiết bài viết, FAQ, Chính sách, Liên hệ.
   - **File phụ trách chính**:
     + `src/routes/catalog.js`, `src/routes/staticPages.js`
     + `src/views/layouts/admin.ejs`, `src/views/layouts/static.ejs`
     + `src/views/admin/stations.ejs`, `routes.ejs`, `buses.ejs`, `content.ejs`
     + `src/views/static/*`

3. **Võ Tấn Phát (MSSV: 2403700096) — Nhóm 3: Lịch chạy và tìm kiếm chuyến**
   - **Phạm vi chức năng**:
     + Giao diện khách hàng chung (`layouts/main.ejs`, `app.css`, `app.js`).
     + Quản lý chuyến xe, gán xe, cấu hình điểm dừng, lập lịch chạy hàng loạt theo ngày.
     + Kiểm soát vòng đời chuyến (draft → active → departed → completed / cancelled kèm hoàn 100%).
     + Trang chủ, trang tìm chuyến với AJAX Autocomplete điểm đi/đến, lọc (loại xe, khung giờ, giá) và sắp xếp không tải lại trang.
     + Trang chi tiết chuyến (lộ trình điểm dừng, tiện ích, chính sách).
   - **File phụ trách chính**:
     + `src/routes/trips.js`
     + `src/views/layouts/main.ejs`, `src/views/home.ejs`
     + `src/views/trips/search.ejs`, `src/views/trips/detail.ejs`
     + `src/views/admin/trips.ejs`

4. **Trần Nhật Khôi (MSSV: 2403700275) — Nhóm 4: Đặt vé, chọn ghế và thanh toán**
   - **Phạm vi chức năng**:
     + Sơ đồ chọn ghế trực quan (1 tầng / 2 tầng) cập nhật trạng thái ghế liên tục bằng AJAX polling.
     + Cơ chế giữ ghế 10 phút trong transaction PostgreSQL, đếm ngược và tự động giải phóng ghế quá hạn (expired).
     + Quy trình đặt vé trọn vẹn cho cả Khách hàng đã đăng nhập và Khách vãng lai (Guest checkout), áp dụng mã khuyến mãi.
     + Cổng thanh toán giả lập (VNPay/MoMo/Thẻ: thành công, thất bại, hủy đơn).
     + Tra cứu vé bằng mã đặt chỗ và hủy vé theo chính sách (>= 24 giờ hoàn 100%).
     + Thiết kế schema và dữ liệu mẫu tiếng Việt dùng chung.
   - **File phụ trách chính**:
     + `src/db/schema.sql`, `src/db/seed.js`, `src/utils/format.js`
     + `src/services/bookingService.js`, `src/routes/booking.js`
     + `src/views/booking/select-seats.ejs`, `payment.ejs`, `lookup.ejs`

5. **Nguyễn Thành Công (MSSV: 2403700107) — Nhóm 5: Vé điện tử, vận hành, báo cáo và trợ lý ảo**
   - **Phạm vi chức năng**:
     + Vé điện tử tích hợp mã QR cho từng vé (in/lưu PDF) và dịch vụ gửi email (SMTP Mailpit + Hộp thư demo `/dev/emails`).
     + Quản lý đặt chỗ cho quản trị viên.
     + Giao diện soát vé (check-in) bằng AJAX cho nhân viên bến xe (`staff`) và admin.
     + Dashboard thống kê doanh thu, số vé bán, tỉ lệ lấp đầy theo thời gian & theo tuyến (Chart.js AJAX + xuất CSV).
     + Trợ lý ảo Chatbot (AJAX) hỗ trợ tìm chuyến, tra cứu mã vé và giải đáp chính sách.
     + Đóng gói Docker Compose và viết kiểm thử tích hợp tự động.
   - **File phụ trách chính**:
     + `src/services/emailService.js`, `src/services/chatbotService.js`
     + `src/routes/operations.js`
     + `src/views/tickets/eticket.ejs`, `src/views/staff/checkin.ejs`, `src/views/admin/dashboard.ejs`, `bookings.ejs`
     + `Dockerfile`, `docker-compose.yml`, `tests/integration.test.js`

## 3. Lịch trình chuẩn bị cho buổi báo cáo tuần sau (7 ngày)

1. **Ngày 1 – 2 (Khởi tạo Git & Đọc hiểu code phần mình)**
   - Nhóm trưởng đẩy mã nguồn lên GitHub, tạo 5 nhánh: `feat/tv1-auth`, `feat/tv2-catalog`, `feat/tv3-trips`, `feat/tv4-booking`, `feat/tv5-operations`.
   - Từng thành viên chạy thử ứng dụng trên máy cá nhân bằng Docker Compose (hoặc `npm run dev:local`), đọc kỹ code thuộc module mình phụ trách.

2. **Ngày 3 – 4 (Tinh chỉnh & Commit theo từng nhánh)**
   - Mỗi thành viên kiểm thử kỹ toàn bộ case trong phần mình (bao gồm cả case lỗi), chỉnh sửa giao diện hoặc bổ sung dữ liệu mẫu nếu cần.
   - Tạo Pull Request vào nhánh `main` để thể hiện rõ lịch sử đóng góp Git của đủ 5 thành viên.

3. **Ngày 5 (Kiểm thử tích hợp & Hoàn thiện Slide/Báo cáo)**
   - Chạy kiểm thử tự động `npm test` và test chéo giữa các vai trò (Guest → Customer → Staff → Admin).
   - Soạn slide thuyết trình ngắn gọn (10–12 slide): Giới thiệu đề tài, Kiến trúc & CSDL, Vòng đời Trip & Booking, Phần trình bày của 5 thành viên, Demo trực tiếp.

4. **Ngày 6 – 7 (Chạy thử Demo tổng duyệt)**
   - Tổng duyệt chạy `docker compose up --build` trên máy mang đi báo cáo.
   - Diễn tập kịch bản demo trong 10–12 phút, chuẩn bị câu trả lời cho các câu hỏi vấn đáp thường gặp (CSRF, giữ ghế 10 phút chống đặt trùng, vòng đời chuyến/đặt chỗ, phân quyền, Docker).

## 4. Kịch bản Demo trực tiếp khi báo cáo (10 phút)

1. **Mở đầu (1 phút — Lê Văn Long)**: Giới thiệu bài toán, kiến trúc SSR + AJAX + PostgreSQL + Docker Compose; demo đăng ký tài khoản mới → mở `/dev/emails` bấm xác thực email → đăng nhập và kiểm tra phân quyền.
2. **Danh mục & Trang tĩnh (1.5 phút — Hồ Thị Thúy Ngân)**: Đăng nhập Admin, giới thiệu quản lý bến xe, tuyến, sơ đồ ghế, đội xe; mở các trang tĩnh Tailwind CSS (`/gioi-thieu`, `/tin-tuc`, `/chinh-sach`, `/faq`).
3. **Lịch chạy & Tìm chuyến (2 phút — Võ Tấn Phát)**: Demo tạo/lập lịch chuyến và chuyển trạng thái vòng đời (`draft` → `active`); ra trang chủ demo AJAX autocomplete, lọc theo loại xe/giá và sắp xếp chuyến.
4. **Đặt vé, chọn ghế & thanh toán (2.5 phút — Trần Nhật Khôi)**: Demo Guest Checkout không cần đăng nhập: mở sơ đồ ghế, giải thích cập nhật AJAX và giữ ghế 10 phút → nhập mã khuyến mãi `VIETBUS10` → thanh toán giả lập → tra cứu vé và demo hủy vé theo chính sách >= 24h.
5. **Vé QR, Soát vé, Báo cáo & Chatbot (3 phút — Nguyễn Thành Công)**: Mở vé điện tử QR và email vé trong `/dev/emails` (hoặc Mailpit cổng 8025) → đăng nhập tài khoản `staff@vietbus.vn` soát vé AJAX → vào Admin Dashboard xem biểu đồ doanh thu/tỉ lệ lấp đầy & xuất CSV → demo Chatbot hỏi tìm chuyến, tra mã `VB202607` và hỏi chính sách hủy vé.
