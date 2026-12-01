const express = require('express');
const QRCode = require('qrcode');
const { query } = require('../db/pool');
const { requireRole } = require('../middleware/auth');
const { expireStaleHolds, cancelBooking } = require('../services/bookingService');
const { handleChatMessage } = require('../services/chatbotService');

const operationsRouter = express.Router();

// ==================== VÉ ĐIỆN TỬ & MÃ QR (Module 5 - Thành viên 5) ====================
operationsRouter.get('/tickets/:bookingCode', async (req, res, next) => {
  try {
    const code = req.params.bookingCode.toUpperCase();
    const bRes = await query(
      `SELECT b.*, t.trip_code, t.departure_time, t.arrival_time, t.status AS trip_status,
              r.name AS route_name, r.code AS route_code,
              os.name AS origin_station, os.city AS origin_city,
              ds.name AS dest_station, ds.city AS dest_city,
              bus.name AS bus_name, bus.license_plate, bus.operator_name,
              ps_sp.name AS pickup_name, ps_sp.address AS pickup_address, ps.scheduled_time AS pickup_time,
              ds_sp.name AS dropoff_name, ds_sp.address AS dropoff_address
       FROM bookings b
       JOIN trips t ON t.id = b.trip_id
       JOIN routes r ON r.id = t.route_id
       JOIN stations os ON os.id = r.origin_station_id
       JOIN stations ds ON ds.id = r.destination_station_id
       LEFT JOIN buses bus ON bus.id = t.bus_id
       LEFT JOIN trip_stops ps ON ps.id = b.pickup_stop_id
       LEFT JOIN stop_points ps_sp ON ps_sp.id = ps.stop_point_id
       LEFT JOIN trip_stops dts ON dts.id = b.dropoff_stop_id
       LEFT JOIN stop_points ds_sp ON ds_sp.id = dts.stop_point_id
       WHERE b.booking_code = $1`,
      [code]
    );
    if (!bRes.rows.length) {
      return res.status(404).render('errors/404', { title: 'Không tìm thấy vé điện tử' });
    }
    const booking = bRes.rows[0];
    const tickets = (
      await query('SELECT * FROM booking_tickets WHERE booking_id = $1 ORDER BY seat_code', [booking.id])
    ).rows;

    // Sinh ảnh QR Code dạng Data URL cho từng vé
    for (const tk of tickets) {
      tk.qrDataUrl = await QRCode.toDataURL(tk.ticket_code, { width: 160, margin: 1 });
    }

    res.render('tickets/eticket', {
      title: `Vé điện tử #${booking.booking_code}`,
      booking,
      tickets,
    });
  } catch (err) {
    next(err);
  }
});

// ==================== HỘP THƯ DEMO (Xem email xác thực & vé điện tử gửi đi) ====================
operationsRouter.get('/dev/emails', async (req, res, next) => {
  try {
    const emails = (await query('SELECT * FROM email_logs ORDER BY created_at DESC LIMIT 30')).rows;
    res.render('operations/dev-emails', {
      title: 'Hộp thư Demo (Email hệ thống đã gửi)',
      emails,
    });
  } catch (err) {
    next(err);
  }
});

// ==================== TRỢ LÝ ẢO CHATBOT AJAX ====================
operationsRouter.post('/api/chatbot', async (req, res, next) => {
  try {
    const message = String(req.body.message || '').trim();
    if (!message) {
      return res.json({ ok: false, reply: 'Vui lòng nhập nội dung câu hỏi.' });
    }
    const result = await handleChatMessage(message, {
      sessionId: req.sessionID,
      userId: req.session.user ? req.session.user.id : null,
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    next(err);
  }
});

// ==================== NHÂN VIÊN SOÁT VÉ (STAFF CHECK-IN) ====================
operationsRouter.get('/staff/checkin', requireRole('staff', 'admin'), async (req, res, next) => {
  try {
    await expireStaleHolds();
    const trips = (
      await query(
        `SELECT t.*, r.name AS route_name, b.name AS bus_name, b.license_plate, sl.total_seats,
                (SELECT COUNT(*)::int FROM booking_tickets bt WHERE bt.trip_id = t.id AND bt.status IN ('paid','checked_in')) AS total_paid,
                (SELECT COUNT(*)::int FROM booking_tickets bt WHERE bt.trip_id = t.id AND bt.status = 'checked_in') AS total_checked_in
         FROM trips t
         JOIN routes r ON r.id = t.route_id
         LEFT JOIN buses b ON b.id = t.bus_id
         LEFT JOIN seat_layouts sl ON sl.id = b.seat_layout_id
         WHERE t.status IN ('active', 'departed')
         ORDER BY t.departure_time ASC`
      )
    ).rows;

    const selectedTripId = Number(req.query.trip_id || (trips[0] ? trips[0].id : 0));
    let selectedTrip = null;
    let passengers = [];

    if (selectedTripId) {
      selectedTrip = trips.find((t) => t.id === selectedTripId) || null;
      passengers = (
        await query(
          `SELECT bt.*, b.booking_code, b.contact_phone, b.contact_email,
                  ps_sp.name AS pickup_name, u.full_name AS checked_by_name
           FROM booking_tickets bt
           JOIN bookings b ON b.id = bt.booking_id
           LEFT JOIN trip_stops ps ON ps.id = b.pickup_stop_id
           LEFT JOIN stop_points ps_sp ON ps_sp.id = ps.stop_point_id
           LEFT JOIN users u ON u.id = bt.checked_in_by
           WHERE bt.trip_id = $1 AND bt.status IN ('paid', 'checked_in')
           ORDER BY bt.seat_code ASC`,
          [selectedTripId]
        )
      ).rows;
    }

    res.render('staff/checkin', {
      title: 'Soát vé & Check-in hành khách',
      layout: req.session.user.role === 'admin' ? 'admin' : 'main',
      trips,
      selectedTrip,
      passengers,
    });
  } catch (err) {
    next(err);
  }
});

// AJAX soát vé bằng mã vé hoặc ID vé
operationsRouter.post('/api/staff/checkin', requireRole('staff', 'admin'), async (req, res, next) => {
  try {
    const ticketCode = String(req.body.ticket_code || '').trim().toUpperCase();
    if (!ticketCode) {
      return res.status(400).json({ ok: false, message: 'Vui lòng nhập hoặc quét mã vé.' });
    }

    const tkRes = await query(
      `SELECT bt.*, b.booking_code, t.trip_code, r.name AS route_name
       FROM booking_tickets bt
       JOIN bookings b ON b.id = bt.booking_id
       JOIN trips t ON t.id = bt.trip_id
       JOIN routes r ON r.id = t.route_id
       WHERE UPPER(bt.ticket_code) = $1`,
      [ticketCode]
    );
    if (!tkRes.rows.length) {
      return res.status(404).json({ ok: false, message: `Không tìm thấy mã vé "${ticketCode}".` });
    }
    const tk = tkRes.rows[0];
    if (tk.status === 'checked_in') {
      return res.json({
        ok: true,
        already: true,
        message: `Vé ${tk.ticket_code} (Ghế ${tk.seat_code} - ${tk.passenger_name}) đã soát vé trước đó.`,
        ticket: tk,
      });
    }
    if (tk.status !== 'paid') {
      return res.status(400).json({
        ok: false,
        message: `Vé ${tk.ticket_code} đang ở trạng thái "${tk.status}", không hợp lệ để lên xe.`,
      });
    }

    const upd = await query(
      `UPDATE booking_tickets
       SET status = 'checked_in', checked_in_at = NOW(), checked_in_by = $1
       WHERE id = $2
       RETURNING *`,
      [req.session.user.id, tk.id]
    );

    res.json({
      ok: true,
      message: `Check-in thành công! Hành khách ${tk.passenger_name} — Ghế ${tk.seat_code} (${tk.route_name}).`,
      ticket: upd.rows[0],
    });
  } catch (err) {
    next(err);
  }
});

// ==================== ADMIN QUẢN LÝ ĐẶT CHỖ ====================
operationsRouter.get('/admin/bookings', requireRole('admin'), async (req, res, next) => {
  try {
    await expireStaleHolds();
    const status = String(req.query.status || '').trim();
    const q = String(req.query.q || '').trim();
    const params = [];
    const where = [];

    if (status && ['pending', 'paid', 'expired', 'cancelled'].includes(status)) {
      params.push(status);
      where.push(`b.status = $${params.length}`);
    }
    if (q) {
      params.push(`%${q}%`);
      where.push(`(b.booking_code ILIKE $${params.length} OR b.contact_name ILIKE $${params.length} OR b.contact_phone ILIKE $${params.length} OR b.contact_email ILIKE $${params.length})`);
    }

    const bookings = (
      await query(
        `SELECT b.*, t.trip_code, t.departure_time, r.name AS route_name,
                (SELECT string_agg(seat_code, ', ' ORDER BY seat_code) FROM booking_tickets WHERE booking_id = b.id) AS seats,
                (SELECT COUNT(*)::int FROM booking_tickets WHERE booking_id = b.id) AS ticket_count
         FROM bookings b
         JOIN trips t ON t.id = b.trip_id
         JOIN routes r ON r.id = t.route_id
         ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
         ORDER BY b.created_at DESC
         LIMIT 100`,
        params
      )
    ).rows;

    res.render('admin/bookings', {
      title: 'Quản lý đặt chỗ',
      layout: 'admin',
      bookings,
      filters: { status, q },
    });
  } catch (err) {
    next(err);
  }
});

operationsRouter.post('/admin/bookings/:code/cancel', requireRole('admin'), async (req, res, next) => {
  try {
    const result = await cancelBooking(req.params.code.toUpperCase(), {
      reason: req.body.reason || 'Hủy bởi quản trị viên (hoàn tiền)',
      forceByAdmin: true,
    });
    req.flash('success', result.message);
    res.redirect('/admin/bookings');
  } catch (err) {
    req.flash('error', err.message);
    res.redirect('/admin/bookings');
  }
});

// ==================== ADMIN DASHBOARD & BÁO CÁO THỐNG KÊ ====================
async function getReportSummary(days = 30) {
  const safeDays = Math.min(Math.max(Number(days || 30), 1), 365);

  const [kpiRes, byDateRes, byRouteRes] = await Promise.all([
    query(
      `SELECT
        COALESCE(SUM(CASE WHEN b.status = 'paid' THEN b.total_amount ELSE 0 END), 0)::bigint AS total_revenue,
        (SELECT COUNT(*)::int FROM booking_tickets WHERE status IN ('paid','checked_in')) AS total_tickets_sold,
        (SELECT COUNT(*)::int FROM trips WHERE status = 'active') AS active_trips_count,
        (SELECT COUNT(*)::int FROM users WHERE role = 'customer') AS customers_count,
        (SELECT COUNT(*)::int FROM bookings WHERE status = 'paid') AS paid_bookings_count
       FROM bookings b`
    ),
    query(
      `SELECT TO_CHAR(b.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS day,
              COALESCE(SUM(b.total_amount), 0)::bigint AS revenue,
              COUNT(bt.id)::int AS tickets_sold
       FROM bookings b
       LEFT JOIN booking_tickets bt ON bt.booking_id = b.id AND bt.status IN ('paid', 'checked_in')
       WHERE b.status = 'paid' AND b.created_at >= NOW() - ($1 || ' days')::interval
       GROUP BY day
       ORDER BY day ASC`,
      [String(safeDays)]
    ),
    query(
      `SELECT r.code, r.name AS route_name,
              COUNT(DISTINCT t.id)::int AS trips_count,
              COALESCE(SUM(sl.total_seats), 0)::int AS total_capacity,
              COALESCE(SUM(sold.sold_cnt), 0)::int AS sold_tickets,
              COALESCE(SUM(rev.route_rev), 0)::bigint AS revenue
       FROM routes r
       LEFT JOIN trips t ON t.route_id = r.id AND t.status IN ('active','departed','completed')
       LEFT JOIN buses bus ON bus.id = t.bus_id
       LEFT JOIN seat_layouts sl ON sl.id = bus.seat_layout_id
       LEFT JOIN (
         SELECT trip_id, COUNT(*)::int AS sold_cnt
         FROM booking_tickets WHERE status IN ('paid','checked_in')
         GROUP BY trip_id
       ) sold ON sold.trip_id = t.id
       LEFT JOIN (
         SELECT trip_id, SUM(total_amount)::bigint AS route_rev
         FROM bookings WHERE status = 'paid'
         GROUP BY trip_id
       ) rev ON rev.trip_id = t.id
       GROUP BY r.id, r.code, r.name
       ORDER BY revenue DESC`
    ),
  ]);

  const byRoute = byRouteRes.rows.map((r) => ({
    ...r,
    occupancy_rate: r.total_capacity > 0 ? Number(((r.sold_tickets / r.total_capacity) * 100).toFixed(1)) : 0,
  }));

  const totalCap = byRoute.reduce((acc, r) => acc + Number(r.total_capacity || 0), 0);
  const totalSold = byRoute.reduce((acc, r) => acc + Number(r.sold_tickets || 0), 0);
  const avgOccupancy = totalCap > 0 ? Number(((totalSold / totalCap) * 100).toFixed(1)) : 0;

  return {
    kpi: {
      ...kpiRes.rows[0],
      avg_occupancy: avgOccupancy,
    },
    byDate: byDateRes.rows,
    byRoute,
  };
}

operationsRouter.get('/admin/dashboard', requireRole('admin'), async (req, res, next) => {
  try {
    const days = Number(req.query.days || 30);
    const summary = await getReportSummary(days);
    const recentBookings = (
      await query(
        `SELECT b.*, r.name AS route_name, t.departure_time
         FROM bookings b
         JOIN trips t ON t.id = b.trip_id
         JOIN routes r ON r.id = t.route_id
         ORDER BY b.created_at DESC LIMIT 8`
      )
    ).rows;
    res.render('admin/dashboard', {
      title: 'Dashboard & Báo cáo thống kê',
      layout: 'admin',
      summary,
      recentBookings,
      days,
    });
  } catch (err) {
    next(err);
  }
});

operationsRouter.get('/api/admin/reports/summary', requireRole('admin'), async (req, res, next) => {
  try {
    const summary = await getReportSummary(Number(req.query.days || 30));
    res.json({ ok: true, ...summary });
  } catch (err) {
    next(err);
  }
});

operationsRouter.get('/admin/reports/export.csv', requireRole('admin'), async (req, res, next) => {
  try {
    const summary = await getReportSummary(Number(req.query.days || 30));
    const header = 'MaTuyen,TenTuyen,SoChuyen,TongGhe,VeDaBan,TiLeLapDay(%),DoanhThu(VND)\n';
    const lines = summary.byRoute.map(
      (r) => `"${r.code}","${r.route_name}",${r.trips_count},${r.total_capacity},${r.sold_tickets},${r.occupancy_rate},${r.revenue}`
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="bao-cao-vietbus.csv"');
    res.send('\uFEFF' + header + lines.join('\n'));
  } catch (err) {
    next(err);
  }
});

module.exports = { operationsRouter };
