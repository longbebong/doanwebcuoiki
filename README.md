# Bus Ticket Booking System — ViệtBus Express (Nhóm 7 - TH1.2)

Ứng dụng web đặt vé xe khách liên tỉnh tại Việt Nam xây dựng theo mô hình SSR (Node.js, Express.js, EJS, PostgreSQL) kết hợp AJAX, Bootstrap 5 (ứng dụng chính), Tailwind CSS (các trang tĩnh) và Docker Compose.

## 1. Cách khởi chạy ứng dụng

### Cách 1: Chạy bằng Docker Compose (Khuyên dùng khi chấm bài / demo)
1. Sao chép file cấu hình mẫu (tùy chọn):
   - `cp .env.example .env`
2. Khởi chạy toàn bộ hệ thống (PostgreSQL 16 + Mailpit + Web App):
   - `docker compose up --build`
3. Truy cập:
   - Ứng dụng web: http://localhost:3000
   - Hộp thư Mailpit (xem email SMTP gửi ra): http://localhost:8025
   - Hộp thư Demo tích hợp sẵn trong web: http://localhost:3000/dev/emails

### Cách 2: Chạy nhanh trực tiếp bằng Node.js (trên máy chưa cài Docker / PostgreSQL)
1. Cài đặt thư viện:
   - `npm install`
2. Chạy ứng dụng với PostgreSQL nhúng (PGlite):
   - `npm run dev:local`
3. Truy cập: http://localhost:3000

### Chạy kiểm thử tích hợp tự động
- `npm test`

## 2. Tài khoản & dữ liệu mẫu có sẵn
- Quản trị viên (Admin): `admin@vietbus.vn` / `Admin@123`
- Nhân viên soát vé (Staff): `staff@vietbus.vn` / `Staff@123`
- Khách hàng (Customer): `khachhang@vietbus.vn` / `Customer@123`
- Mã đặt chỗ mẫu để tra cứu / Chatbot: `VB202607`, `VBGST777`, `VBNT2026`
- Mã vé mẫu để test soát vé (Staff): `TK-VB202607-A01`, `TK-VB202607-A02`
- Mã khuyến mãi mẫu: `VIETBUS10`, `CHAOHE50`, `NHOM7UMT`

## 3. Phân công thành viên Nhóm 7
Xem chi tiết tại file `PHAN_CONG_NHOM_7.md`.
