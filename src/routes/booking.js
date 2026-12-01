const express = require('express');
const rateLimit = require('express-rate-limit');
const { query } = require('../db/pool');
const {
  SEAT_HOLD_MINUTES,
  CANCEL_HOURS_BEFORE,
  expireStaleHolds,
  getTripSeatMap,
  validatePromotionCode,
  createBookingHold,
  completeSimulatedPayment,
  cancelBooking,
} = require('../services/bookingService');

const bookingRouter = express.Router();

const bookingLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
});

// ==================== CHỌN GHẾ & ĐẶT VÉ (Module 4 - Thành viên 4) ====================
bookingRouter.get('/trips/:id/book', async (req, res, next) => {
  try {
    const tripId = Number(req.params.id);
    const data = await getTripSeatMap(tripId);
    if (!data) {
      return res.status(404).render('errors/404', { title: 'Không tìm thấy chuyến xe' });
    }
    if (data.trip.status !== 'active') {
      req.flash('warning', 'Chuyến xe này hiện không còn mở bán vé.');
      return res.redirect(`/trips/${tripId}`);
    }

    const stops = (
      await query(
        `SELECT ts.*, sp.name AS stop_name, sp.address AS stop_address, s.city
         FROM trip_stops ts
         JOIN stop_points sp ON sp.id = ts.stop_point_id
         JOIN stations s ON s.id = sp.station_id
         WHERE ts.trip_id = $1
         ORDER BY ts.stop_order`,
        [tripId]
      )
    ).rows;

    const pickupStops = stops.filter((s) => s.stop_role === 'pickup' || s.stop_role === 'both');
    const dropoffStops = stops.filter((s) => s.stop_role === 'dropoff' || s.stop_role === 'both');

    res.render('booking/select-seats', {
      title: `Chọn ghế — ${data.trip.route_name}`,
      trip: data.trip,
      layoutData: data.layout,
      seatStatus: data.seatStatus,
      availableSeats: data.availableSeats,
      totalSeats: data.totalSeats,
      pickupStops: pickupStops.length ? pickupStops : stops,
      dropoffStops: dropoffStops.length ? dropoffStops : stops,
      holdMinutes: SEAT_HOLD_MINUTES,
    });
  } catch (err) {
    next(err);
  }
});

// AJAX Polling trạng thái ghế thời gian thực
bookingRouter.get('/api/trips/:id/seats', async (req, res, next) => {
  try {
    const data = await getTripSeatMap(Number(req.params.id));
    if (!data) return res.status(404).json({ ok: false, message: 'Không tìm thấy chuyến xe.' });
    res.json({
      ok: true,
      tripStatus: data.trip.status,
      price: data.trip.price,
      seatStatus: data.seatStatus,
      availableSeats: data.availableSeats,
      totalSeats: data.totalSeats,
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

// AJAX kiểm tra mã khuyến mãi
bookingRouter.get('/api/promotions/validate', async (req, res, next) => {
  try {
    const code = String(req.query.code || '').trim();
    const subtotal = Number(req.query.subtotal || 0);
    const result = await validatePromotionCode(code, subtotal);
    res.json({ ok: result.valid, ...result });
  } catch (err) {
    next(err);
  }
});

// Tạo đơn giữ ghế (10 phút) — hỗ trợ cả Customer & Guest checkout
bookingRouter.post('/trips/:id/book', bookingLimiter, async (req, res, next) => {
  try {
    const tripId = Number(req.params.id);
    const rawSeats = req.body.seats;
    const seatCodes = Array.isArray(rawSeats)
      ? rawSeats
      : String(rawSeats || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);

    const contactName = String(req.body.contact_name || '').trim();
    const contactEmail = String(req.body.contact_email || '').trim().toLowerCase();
    const contactPhone = String(req.body.contact_phone || '').trim();

    if (!contactName || !contactEmail || !contactPhone) {
      req.flash('error', 'Vui lòng nhập đầy đủ họ tên, email và số điện thoại liên hệ.');
      return res.redirect(`/trips/${tripId}/book`);
    }

    const booking = await createBookingHold({
      tripId,
      userId: req.session.user ? req.session.user.id : null,
      seatCodes,
      contactName,
      contactEmail,
      contactPhone,
      pickupStopId: req.body.pickup_stop_id || null,
      dropoffStopId: req.body.dropoff_stop_id || null,
      promotionCode: req.body.promotion_code || null,
    });

    req.flash('info', `Đã giữ ${seatCodes.length} ghế (${seatCodes.join(', ')}) trong ${SEAT_HOLD_MINUTES} phút. Vui lòng hoàn tất thanh toán.`);
    return res.redirect(`/payment/${booking.booking_code}`);
  } catch (err) {
    req.flash('error', err.message || 'Không thể giữ ghế.');
    return res.redirect(`/trips/${req.params.id}/book`);
  }
});

// ==================== CỔNG THANH TOÁN GIẢ LẬP ====================
bookingRouter.get('/payment/:bookingCode', async (req, res, next) => {
  try {
    await expireStaleHolds();
    const bRes = await query(
      `SELECT b.*, t.trip_code, t.departure_time, t.arrival_time,
              r.name AS route_name, bus.name AS bus_name, bus.license_plate,
              ps_sp.name AS pickup_name, ds_sp.name AS dropoff_name
       FROM bookings b
       JOIN trips t ON t.id = b.trip_id
       JOIN routes r ON r.id = t.route_id
       LEFT JOIN buses bus ON bus.id = t.bus_id
       LEFT JOIN trip_stops ps ON ps.id = b.pickup_stop_id
       LEFT JOIN stop_points ps_sp ON ps_sp.id = ps.stop_point_id
       LEFT JOIN trip_stops ds ON ds.id = b.dropoff_stop_id
       LEFT JOIN stop_points ds_sp ON ds_sp.id = ds.stop_point_id
       WHERE b.booking_code = $1`,
      [req.params.bookingCode.toUpperCase()]
    );
    if (!bRes.rows.length) {
      return res.status(404).render('errors/404', { title: 'Không tìm thấy đơn đặt chỗ' });
    }
    const booking = bRes.rows[0];
    if (booking.status === 'paid') {
      return res.redirect(`/tickets/${booking.booking_code}`);
    }
    const tickets = (await query('SELECT * FROM booking_tickets WHERE booking_id = $1 ORDER BY seat_code', [booking.id])).rows;
    res.render('booking/payment', {
      title: `Thanh toán đơn #${booking.booking_code}`,
      booking,
      tickets,
    });
  } catch (err) {
    next(err);
  }
});

bookingRouter.post('/payment/:bookingCode/process', async (req, res, next) => {
  try {
    const code = req.params.bookingCode.toUpperCase();
    const method = req.body.method || 'vnpay_sim';
    const action = req.body.action || 'success';

    if (action === 'cancel') {
      await cancelBooking(code, { reason: 'Hành khách hủy tại bước thanh toán' });
      req.flash('info', `Đã hủy giữ ghế đơn ${code}.`);
      return res.redirect('/');
    }

    const result = await completeSimulatedPayment(code, method, action === 'fail' ? 'failed' : 'success');
    if (result.status === 'failed') {
      req.flash('error', 'Thanh toán giả lập thất bại. Ghế vẫn đang được giữ trong thời hạn, bạn có thể thử thanh toán lại.');
      return res.redirect(`/payment/${code}`);
    }

    req.flash('success', `Thanh toán thành công! Vé điện tử đã được gửi tới email ${result.booking.contact_email} (xem tại /dev/emails khi demo).`);
    return res.redirect(`/tickets/${code}`);
  } catch (err) {
    req.flash('error', err.message || 'Lỗi xử lý thanh toán.');
    return res.redirect(`/payment/${req.params.bookingCode}`);
  }
});

// ==================== TRA CỨU & HỦY VÉ (Khách vãng lai + Khách hàng) ====================
bookingRouter.get('/lookup', async (req, res, next) => {
  try {
    await expireStaleHolds();
    const code = String(req.query.code || '').trim().toUpperCase();
    const contact = String(req.query.contact || '').trim().toLowerCase();
    let booking = null;
    let tickets = [];
    let notFound = false;

    if (code) {
      const bRes = await query(
        `SELECT b.*, t.trip_code, t.departure_time, t.arrival_time, t.status AS trip_status,
                r.name AS route_name, bus.name AS bus_name, bus.license_plate,
                ps_sp.name AS pickup_name, ds_sp.name AS dropoff_name
         FROM bookings b
         JOIN trips t ON t.id = b.trip_id
         JOIN routes r ON r.id = t.route_id
         LEFT JOIN buses bus ON bus.id = t.bus_id
         LEFT JOIN trip_stops ps ON ps.id = b.pickup_stop_id
         LEFT JOIN stop_points ps_sp ON ps_sp.id = ps.stop_point_id
         LEFT JOIN trip_stops ds ON ds.id = b.dropoff_stop_id
         LEFT JOIN stop_points ds_sp ON ds_sp.id = ds.stop_point_id
         WHERE b.booking_code = $1`,
        [code]
      );
      if (bRes.rows.length) {
        const b = bRes.rows[0];
        const contactMatch =
          !contact ||
          String(b.contact_phone || '').toLowerCase() === contact ||
          String(b.contact_email || '').toLowerCase() === contact;
        if (contactMatch) {
          booking = b;
          tickets = (await query('SELECT * FROM booking_tickets WHERE booking_id = $1 ORDER BY seat_code', [b.id])).rows;
        } else {
          notFound = true;
        }
      } else {
        notFound = true;
      }
    }

    res.render('booking/lookup', {
      title: 'Tra cứu & Hủy vé',
      booking,
      tickets,
      notFound,
      queryCode: code,
      queryContact: req.query.contact || '',
      cancelHoursBefore: CANCEL_HOURS_BEFORE,
    });
  } catch (err) {
    next(err);
  }
});

bookingRouter.post('/bookings/:bookingCode/cancel', async (req, res, next) => {
  try {
    const code = req.params.bookingCode.toUpperCase();
    const reason = String(req.body.reason || 'Hành khách yêu cầu hủy vé').trim();
    const contactVerify = String(req.body.contact_verify || '').trim().toLowerCase();

    const bRes = await query('SELECT * FROM bookings WHERE booking_code = $1', [code]);
    if (!bRes.rows.length) {
      req.flash('error', 'Không tìm thấy mã đặt chỗ.');
      return res.redirect('/lookup');
    }
    const b = bRes.rows[0];

    const isOwner = req.session.user && b.user_id && req.session.user.id === b.user_id;
    const isAdmin = req.session.user && req.session.user.role === 'admin';
    const isGuestVerified =
      contactVerify &&
      (String(b.contact_phone || '').toLowerCase() === contactVerify ||
        String(b.contact_email || '').toLowerCase() === contactVerify);

    if (!isOwner && !isAdmin && !isGuestVerified) {
      req.flash('error', 'Vui lòng xác nhận đúng số điện thoại hoặc email đặt vé để hủy.');
      return res.redirect(`/lookup?code=${code}`);
    }

    const result = await cancelBooking(code, { reason, forceByAdmin: isAdmin });
    req.flash('success', result.message);

    if (req.body.redirect_to === 'account') return res.redirect('/account/bookings');
    return res.redirect(`/lookup?code=${code}`);
  } catch (err) {
    req.flash('error', err.message || 'Không thể hủy vé.');
    if (req.body.redirect_to === 'account') return res.redirect('/account/bookings');
    return res.redirect(`/lookup?code=${req.params.bookingCode}`);
  }
});

module.exports = { bookingRouter };
