const { query } = require('../db/pool');
const { formatVnd, formatDateTime, bookingStatusBadge } = require('../utils/format');

const CITY_PATTERNS = [
  { key: 'TP. Hồ Chí Minh', aliases: ['hcm', 'sài gòn', 'sai gon', 'tp.hcm', 'tp hcm', 'hồ chí minh', 'ho chi minh'] },
  { key: 'Đà Lạt', aliases: ['đà lạt', 'da lat', 'dalat', 'lâm đồng'] },
  { key: 'Nha Trang', aliases: ['nha trang', 'nhatrang', 'khánh hòa'] },
  { key: 'Cần Thơ', aliases: ['cần thơ', 'can tho', 'cantho'] },
  { key: 'Vũng Tàu', aliases: ['vũng tàu', 'vung tau', 'vungtau'] },
  { key: 'Đà Nẵng', aliases: ['đà nẵng', 'da nang', 'danang'] },
  { key: 'Hà Nội', aliases: ['hà nội', 'ha noi', 'hanoi'] },
];

function detectCities(textLower) {
  const found = [];
  for (const city of CITY_PATTERNS) {
    let bestPos = -1;
    for (const alias of city.aliases) {
      const pos = textLower.indexOf(alias);
      if (pos !== -1 && (bestPos === -1 || pos < bestPos)) {
        bestPos = pos;
      }
    }
    if (bestPos !== -1) {
      found.push({ city: city.key, pos: bestPos });
    }
  }
  found.sort((a, b) => a.pos - b.pos);
  return found.map((f) => f.city);
}

async function handleChatMessage(message, { sessionId = null, userId = null } = {}) {
  const raw = String(message || '').trim();
  const lower = raw.toLowerCase();
  let intent = 'fallback';
  let reply = '';
  let links = [];

  // 1. Tra cứu vé theo mã đặt chỗ (VD: VB202607, VBGST777) hoặc mã vé (TK-...)
  const bookingMatch = raw.toUpperCase().match(/\bVB[A-Z0-9]{4,10}\b/);
  if (bookingMatch) {
    intent = 'lookup_booking';
    const code = bookingMatch[0];
    const bRes = await query(
      `SELECT b.*, t.departure_time, r.name AS route_name,
              (SELECT string_agg(seat_code, ', ' ORDER BY seat_code) FROM booking_tickets WHERE booking_id = b.id) AS seats
       FROM bookings b
       JOIN trips t ON t.id = b.trip_id
       JOIN routes r ON r.id = t.route_id
       WHERE b.booking_code = $1`,
      [code]
    );
    if (bRes.rows.length) {
      const b = bRes.rows[0];
      const st = bookingStatusBadge(b.status);
      reply =
        `Thông tin đơn đặt chỗ ${b.booking_code}:\n` +
        `• Tuyến: ${b.route_name}\n` +
        `• Khởi hành: ${formatDateTime(b.departure_time)}\n` +
        `• Ghế: ${b.seats || 'N/A'}\n` +
        `• Tổng tiền: ${formatVnd(b.total_amount)}\n` +
        `• Trạng thái: ${st.label}`;
      links.push({ label: `Xem chi tiết đơn ${b.booking_code}`, url: `/lookup?code=${b.booking_code}` });
      if (b.status === 'paid') {
        links.push({ label: 'Mở vé điện tử QR', url: `/tickets/${b.booking_code}` });
      }
    } else {
      reply = `Mình không tìm thấy mã đặt chỗ "${code}". Bạn vui lòng kiểm tra lại mã hoặc vào trang Tra cứu vé nhé.`;
      links.push({ label: 'Trang tra cứu vé', url: '/lookup' });
    }
  }

  // 2. Tìm chuyến theo thành phố
  if (!reply) {
    const cities = detectCities(lower);
    if (cities.length >= 1 && (lower.includes('tìm') || lower.includes('chuyến') || lower.includes('đi') || lower.includes('vé') || cities.length >= 2)) {
      intent = 'search_trips';
      const fromCity = cities.length >= 2 ? cities[0] : '';
      const toCity = cities.length >= 2 ? cities[1] : cities[0];
      const params = [];
      const where = ["t.status = 'active'", 't.departure_time >= NOW()'];

      if (fromCity && toCity) {
        params.push(`%${fromCity}%`, `%${toCity}%`);
        where.push(`os.city ILIKE $1 AND ds.city ILIKE $2`);
      } else {
        params.push(`%${toCity}%`);
        where.push(`(ds.city ILIKE $1 OR os.city ILIKE $1)`);
      }

      const tRes = await query(
        `SELECT t.id, t.trip_code, t.departure_time, t.price, r.name AS route_name, b.name AS bus_name,
                (sl.total_seats - COALESCE((SELECT COUNT(*)::int FROM booking_tickets bt WHERE bt.trip_id = t.id AND bt.status IN ('pending','paid','checked_in')),0))::int AS avail
         FROM trips t
         JOIN routes r ON r.id = t.route_id
         JOIN stations os ON os.id = r.origin_station_id
         JOIN stations ds ON ds.id = r.destination_station_id
         JOIN buses b ON b.id = t.bus_id
         JOIN seat_layouts sl ON sl.id = b.seat_layout_id
         WHERE ${where.join(' AND ')}
         ORDER BY t.departure_time ASC
         LIMIT 4`,
        params
      );

      if (tRes.rows.length) {
        const lines = tRes.rows.map(
          (t) => `• ${t.route_name} | ${formatDateTime(t.departure_time)} | ${formatVnd(t.price)} (còn ${t.avail} ghế)`
        );
        reply = `Mình tìm thấy ${tRes.rows.length} chuyến sắp chạy phù hợp:\n${lines.join('\n')}`;
        for (const t of tRes.rows.slice(0, 3)) {
          links.push({ label: `Đặt ${t.route_name} (${formatVnd(t.price)})`, url: `/trips/${t.id}/book` });
        }
      } else {
        reply = `Hiện chưa có chuyến mở bán phù hợp cho ${fromCity ? fromCity + ' → ' : ''}${toCity}. Bạn có thể xem tất cả chuyến đang mở bán tại trang Tìm chuyến.`;
        links.push({ label: 'Xem tất cả chuyến', url: '/trips/search' });
      }
    }
  }

  // 3. Chính sách hủy vé / hoàn tiền / giữ ghế / hành lý / khuyến mãi
  if (!reply) {
    if (lower.includes('hủy') || lower.includes('hoàn tiền') || lower.includes('đổi vé')) {
      intent = 'policy_cancel';
      reply =
        'Chính sách hủy vé ViệtBus Express:\n' +
        '• Hủy trước giờ khởi hành từ 24 giờ trở lên: Hỗ trợ hủy trực tuyến miễn phí và hoàn 100% giá vé.\n' +
        '• Hủy dưới 24 giờ trước giờ chạy: Không hỗ trợ hủy trực tuyến.\n' +
        '• Nếu nhà xe hủy chuyến: Tự động hoàn tiền 100% cho toàn bộ hành khách.';
      links.push({ label: 'Xem chi tiết chính sách', url: '/chinh-sach' });
      links.push({ label: 'Tra cứu & hủy vé', url: '/lookup' });
    } else if (lower.includes('khuyến mãi') || lower.includes('mã giảm') || lower.includes('voucher') || lower.includes('giảm giá')) {
      intent = 'promotions';
      const promos = (
        await query('SELECT code, title, description FROM promotions WHERE is_active = TRUE AND valid_to >= NOW() LIMIT 4')
      ).rows;
      if (promos.length) {
        reply =
          'Các mã khuyến mãi đang áp dụng:\n' +
          promos.map((p) => `• ${p.code}: ${p.title}`).join('\n');
      } else {
        reply = 'Hiện chưa có chương trình khuyến mãi nào đang mở.';
      }
      links.push({ label: 'Xem trang Khuyến mãi', url: '/tin-tuc' });
    } else if (lower.includes('hành lý') || lower.includes('trẻ em') || lower.includes('giữ ghế') || lower.includes('thanh toán') || lower.includes('không cần tài khoản')) {
      intent = 'faq_lookup';
      const faqs = (await query('SELECT question, answer FROM faqs WHERE is_published = TRUE ORDER BY sort_order')).rows;
      const matched = faqs.find((f) => {
        const text = `${f.question} ${f.answer}`.toLowerCase();
        return (
          (lower.includes('hành lý') && text.includes('hành lý')) ||
          (lower.includes('giữ ghế') && text.includes('giữ')) ||
          (lower.includes('tài khoản') && text.includes('tài khoản')) ||
          (lower.includes('lên xe') && text.includes('lên xe'))
        );
      });
      reply = matched
        ? `${matched.question}\n→ ${matched.answer}`
        : 'Bạn có thể đặt vé không cần tài khoản (Guest Checkout), hệ thống giữ ghế 10 phút khi thanh toán và miễn cước 20kg hành lý ký gửi.';
      links.push({ label: 'Xem toàn bộ FAQ', url: '/faq' });
    } else if (lower.includes('tra cứu') || lower.includes('mã đặt chỗ') || lower.includes('vé của tôi')) {
      intent = 'lookup_guide';
      reply = 'Để tra cứu vé, bạn chỉ cần nhắn trực tiếp Mã đặt chỗ vào đây (ví dụ: VB202607 hoặc VBGST777) hoặc truy cập trang Tra cứu vé nhé!';
      links.push({ label: 'Mở trang Tra cứu vé', url: '/lookup' });
    } else if (lower.includes('xin chào') || lower.includes('hello') || lower.includes('hi') || lower.includes('chào')) {
      intent = 'greeting';
      reply =
        'Xin chào! Mình là Trợ lý ảo ViệtBus Express. Mình có thể giúp bạn:\n' +
        '1. Tìm chuyến xe (VD: "Tìm chuyến đi Đà Lạt", "HCM đi Nha Trang")\n' +
        '2. Tra cứu vé nhanh (VD: "Tra cứu VB202607")\n' +
        '3. Giải đáp chính sách hủy vé, hành lý, mã khuyến mãi.';
    } else {
      intent = 'fallback';
      reply =
        'Mình chưa rõ ý bạn lắm. Bạn có thể thử hỏi:\n' +
        '• "Tìm chuyến HCM đi Đà Lạt"\n' +
        '• "Tra cứu mã VB202607"\n' +
        '• "Chính sách hủy vé thế nào?"\n' +
        '• "Có mã khuyến mãi nào không?"';
      links.push({ label: 'Tìm chuyến xe', url: '/trips/search' });
      links.push({ label: 'Câu hỏi thường gặp', url: '/faq' });
    }
  }

  await query(
    `INSERT INTO chat_logs (session_id, user_id, user_message, bot_reply, intent)
     VALUES ($1,$2,$3,$4,$5)`,
    [sessionId, userId, raw, reply, intent]
  );

  return { intent, reply, links };
}

module.exports = { handleChatMessage };
