// Kiểm thử tích hợp toàn bộ 5 nhóm chức năng (Module 5 - Kiểm thử tích hợp)
process.env.USE_PGLITE = 'true';
process.env.PGLITE_DIR = 'memory://';
process.env.NODE_ENV = 'test';

const assert = require('assert');
const http = require('http');
const { createApp } = require('../src/app');
const { initDb } = require('../src/db/init');
const { seedDb } = require('../src/db/seed');
const { query, closePool } = require('../src/db/pool');

class TestClient {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
    this.cookie = '';
    this.csrf = '';
  }

  async request(path, { method = 'GET', body = null, headers = {}, isJson = false } = {}) {
    const reqHeaders = { ...headers };
    if (this.cookie) reqHeaders.Cookie = this.cookie;

    let payload = null;
    if (body) {
      if (isJson) {
        payload = JSON.stringify(body);
        reqHeaders['Content-Type'] = 'application/json';
        reqHeaders.Accept = 'application/json';
        if (this.csrf) reqHeaders['X-CSRF-Token'] = this.csrf;
      } else {
        const params = new URLSearchParams({ ...(this.csrf ? { _csrf: this.csrf } : {}), ...body });
        payload = params.toString();
        reqHeaders['Content-Type'] = 'application/x-www-form-urlencoded';
      }
      reqHeaders['Content-Length'] = Buffer.byteLength(payload);
    }

    return new Promise((resolve, reject) => {
      const url = new URL(this.baseUrl + path);
      const req = http.request(
        { hostname: url.hostname, port: url.port, path: url.pathname + url.search, method, headers: reqHeaders },
        (res) => {
          const setCookies = res.headers['set-cookie'];
          if (setCookies && setCookies.length) {
            this.cookie = setCookies.map((c) => c.split(';')[0]).join('; ');
          }
          let data = '';
          res.on('data', (chunk) => (data += chunk));
          res.on('end', () => {
            const csrfMatch = data.match(/name="csrf-token" content="([^"]+)"/);
            if (csrfMatch) this.csrf = csrfMatch[1];
            resolve({ status: res.statusCode, headers: res.headers, body: data });
          });
        }
      );
      req.on('error', reject);
      if (payload) req.write(payload);
      req.end();
    });
  }
}

async function runTests() {
  await initDb();
  await seedDb();

  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  let passed = 0;

  async function test(name, fn) {
    try {
      await fn();
      passed++;
      console.log(`  [PASS] ${name}`);
    } catch (err) {
      console.error(`  [FAIL] ${name}:`, err.message);
      throw err;
    }
  }

  try {
    console.log('=== CHẠY KIỂM THỬ TÍCH HỢP BUS TICKET BOOKING SYSTEM (NHÓM 7) ===');

    const guest = new TestClient(baseUrl);

    await test('1. Trang chủ SSR (Bootstrap) & các trang tĩnh (Tailwind CSS) hoạt động 200 OK', async () => {
      const home = await guest.request('/');
      assert.strictEqual(home.status, 200);
      assert(home.body.includes('ViệtBus Express'));
      assert(home.body.includes('bootstrap@5.3.3'));

      for (const p of ['/gioi-thieu', '/tin-tuc', '/faq', '/chinh-sach', '/lien-he']) {
        const r = await guest.request(p);
        assert.strictEqual(r.status, 200, `Failed static page ${p}`);
        assert(r.body.includes('cdn.tailwindcss.com'), `Static page ${p} must use Tailwind CSS`);
      }
    });

    await test('2. AJAX Autocomplete & Tìm kiếm / lọc / sắp xếp chuyến xe', async () => {
      const sug = await guest.request('/api/stations/suggest?q=Đà');
      assert.strictEqual(sug.status, 200);
      const sugJson = JSON.parse(sug.body);
      assert(sugJson.ok && sugJson.items.length > 0);

      const search = await guest.request('/api/trips/search?from=Hồ Chí Minh&to=Đà Lạt&sort=price_asc');
      assert.strictEqual(search.status, 200);
      const searchJson = JSON.parse(search.body);
      assert(searchJson.ok && searchJson.count > 0);
    });

    await test('3. Đăng ký -> Xác thực email -> Đăng nhập -> Phân quyền RBAC', async () => {
      const client = new TestClient(baseUrl);
      await client.request('/auth/register');

      const regRes = await client.request('/auth/register', {
        method: 'POST',
        body: {
          full_name: 'Sinh Viên Test',
          email: 'svtest@umt.edu.vn',
          phone: '0909999888',
          password: 'Password123',
          confirm_password: 'Password123',
        },
      });
      assert.strictEqual(regRes.status, 302);

      // Lấy token xác thực từ DB
      const tokRes = await query(
        `SELECT ev.token FROM email_verifications ev JOIN users u ON u.id = ev.user_id WHERE u.email = 'svtest@umt.edu.vn'`
      );
      assert(tokRes.rows.length === 1);

      // Xác thực email
      const verRes = await client.request('/auth/verify-email/' + tokRes.rows[0].token);
      assert.strictEqual(verRes.status, 302);

      // Đăng nhập
      const loginRes = await client.request('/auth/login', {
        method: 'POST',
        body: { email: 'svtest@umt.edu.vn', password: 'Password123' },
      });
      assert.strictEqual(loginRes.status, 302);

      // Customer vào trang hồ sơ OK, vào trang admin bị 403
      const profRes = await client.request('/account/profile');
      assert.strictEqual(profRes.status, 200);
      const adminBlock = await client.request('/admin/dashboard');
      assert.strictEqual(adminBlock.status, 403);
    });

    await test('4. Guest Checkout: Chọn ghế -> Giữ ghế 10p -> Thanh toán giả lập -> Vé điện tử QR -> Hủy vé >= 24h', async () => {
      // Lấy chuyến VB-DL-102 (khởi hành sau ~28h nên đủ điều kiện hủy >= 24h)
      const tRes = await query("SELECT id FROM trips WHERE trip_code = 'VB-DL-102'");
      const tripId = tRes.rows[0].id;

      const seatsApi = await guest.request(`/api/trips/${tripId}/seats`);
      const seatsJson = JSON.parse(seatsApi.body);
      assert(seatsJson.ok && seatsJson.availableSeats > 5);

      await guest.request(`/trips/${tripId}/book`);
      const bookRes = await guest.request(`/trips/${tripId}/book`, {
        method: 'POST',
        body: {
          seats: 'B05,B06',
          contact_name: 'Khách Vãng Lai Test',
          contact_email: 'guest.test@example.com',
          contact_phone: '0988777666',
          promotion_code: 'VIETBUS10',
        },
      });
      assert.strictEqual(bookRes.status, 302);
      const paymentUrl = bookRes.headers.location;
      assert(paymentUrl.startsWith('/payment/VB'));
      const bookingCode = paymentUrl.split('/').pop();

      // Thanh toán giả lập thành công
      await guest.request(paymentUrl);
      const payRes = await guest.request(`/payment/${bookingCode}/process`, {
        method: 'POST',
        body: { method: 'vnpay_sim', action: 'success' },
      });
      assert.strictEqual(payRes.status, 302);
      assert.strictEqual(payRes.headers.location, `/tickets/${bookingCode}`);

      // Xem vé điện tử QR
      const tkPage = await guest.request(`/tickets/${bookingCode}`);
      assert.strictEqual(tkPage.status, 200);
      assert(tkPage.body.includes('data:image/png;base64,'), 'E-ticket must contain QR code image');

      // Tra cứu vé bằng mã đặt chỗ
      const lookup = await guest.request(`/lookup?code=${bookingCode}&contact=0988777666`);
      assert.strictEqual(lookup.status, 200);
      assert(lookup.body.includes('Đã thanh toán'));

      // Hủy vé theo chính sách >= 24h
      const cancelRes = await guest.request(`/bookings/${bookingCode}/cancel`, {
        method: 'POST',
        body: { contact_verify: '0988777666', reason: 'Test hủy vé' },
      });
      assert.strictEqual(cancelRes.status, 302);
      const bAfter = (await query('SELECT status, refund_amount FROM bookings WHERE booking_code = $1', [bookingCode])).rows[0];
      assert.strictEqual(bAfter.status, 'cancelled');
      assert(bAfter.refund_amount > 0);
    });

    await test('5. Nhân viên soát vé (Staff Check-in AJAX) & Admin Dashboard/Báo cáo + Chatbot', async () => {
      const staff = new TestClient(baseUrl);
      await staff.request('/auth/login');
      await staff.request('/auth/login', {
        method: 'POST',
        body: { email: 'staff@vietbus.vn', password: 'Staff@123' },
      });

      const checkinPage = await staff.request('/staff/checkin');
      assert.strictEqual(checkinPage.status, 200);

      const checkinApi = await staff.request('/api/staff/checkin', {
        method: 'POST',
        isJson: true,
        body: { ticket_code: 'TK-VB202607-A01' },
      });
      const ciJson = JSON.parse(checkinApi.body);
      assert.strictEqual(ciJson.ok, true);
      assert.strictEqual(ciJson.ticket.status, 'checked_in');

      // Admin Dashboard & Reports API
      const admin = new TestClient(baseUrl);
      await admin.request('/auth/login');
      await admin.request('/auth/login', {
        method: 'POST',
        body: { email: 'admin@vietbus.vn', password: 'Admin@123' },
      });
      const dash = await admin.request('/admin/dashboard');
      assert.strictEqual(dash.status, 200);
      const rep = await admin.request('/api/admin/reports/summary?days=30');
      const repJson = JSON.parse(rep.body);
      assert(repJson.ok && Number(repJson.kpi.total_revenue) > 0 && repJson.byRoute.length > 0);

      // Chatbot AJAX
      const botSearch = await guest.request('/api/chatbot', {
        method: 'POST',
        isJson: true,
        body: { message: 'Tìm chuyến HCM đi Đà Lạt' },
      });
      assert.strictEqual(JSON.parse(botSearch.body).intent, 'search_trips');

      const botLookup = await guest.request('/api/chatbot', {
        method: 'POST',
        isJson: true,
        body: { message: 'Tra cứu mã VB202607' },
      });
      assert.strictEqual(JSON.parse(botLookup.body).intent, 'lookup_booking');

      const botPolicy = await guest.request('/api/chatbot', {
        method: 'POST',
        isJson: true,
        body: { message: 'Chính sách hủy vé thế nào?' },
      });
      assert.strictEqual(JSON.parse(botPolicy.body).intent, 'policy_cancel');
    });

    console.log(`\n✅ HOÀN TẤT: ${passed}/${passed} bộ kiểm thử tích hợp đạt yêu cầu!`);
  } finally {
    server.close();
    await closePool();
  }
}

runTests().catch((err) => {
  console.error('❌ KIỂM THỬ THẤT BẠI:', err);
  process.exit(1);
});
