require('dotenv').config();
const { createApp } = require('./app');
const { initDb } = require('./db/init');
const { seedDb } = require('./db/seed');
const { expireStaleHolds } = require('./services/bookingService');

const PORT = Number(process.env.PORT || 3000);

async function start() {
  await initDb();
  await seedDb();

  const app = createApp();

  // Background job tự động giải phóng ghế giữ quá 10 phút
  const timer = setInterval(() => {
    expireStaleHolds().catch(() => {});
  }, 60 * 1000);
  if (timer.unref) timer.unref();

  app.listen(PORT, () => {
    console.log(`========================================================`);
    console.log(` ViệtBus Express (Bus Ticket Booking System - Nhóm 7)`);
    console.log(` Server đang chạy tại: http://localhost:${PORT}`);
    console.log(` Hộp thư Demo (xem email xác thực/vé): http://localhost:${PORT}/dev/emails`);
    console.log(` Tài khoản mẫu:`);
    console.log(`   - Admin:    admin@vietbus.vn / Admin@123`);
    console.log(`   - Staff:    staff@vietbus.vn / Staff@123`);
    console.log(`   - Customer: khachhang@vietbus.vn / Customer@123`);
    console.log(`========================================================`);
  });
}

start().catch((err) => {
  console.error('[SERVER] Khởi động thất bại:', err);
  process.exit(1);
});
