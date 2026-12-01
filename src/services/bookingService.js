const { query, withTransaction } = require('../db/pool');
const {
  generateBookingCode,
  generateTicketCode,
  extractSeatCodes,
} = require('../utils/format');
const { sendETicketEmail, sendCancellationEmail } = require('./emailService');

const SEAT_HOLD_MINUTES = Number(process.env.SEAT_HOLD_MINUTES || 10);
const CANCEL_HOURS_BEFORE = Number(process.env.CANCEL_HOURS_BEFORE || 24);

async function expireStaleHolds() {
  const expired = await query(
    `UPDATE bookings
     SET status = 'expired', updated_at = NOW()
     WHERE status = 'pending' AND hold_expires_at IS NOT NULL AND hold_expires_at < NOW()
     RETURNING id`
  );
  if (expired.rows.length > 0) {
    const ids = expired.rows.map((r) => r.id);
    await query(
      `UPDATE booking_tickets
       SET status = 'expired'
       WHERE booking_id = ANY($1::int[]) AND status = 'pending'`,
      [ids]
    );
  }
  return expired.rows.length;
}

async function getTripSeatMap(tripId) {
  await expireStaleHolds();

  const tripRes = await query(
    `SELECT t.*, r.name AS route_name, r.code AS route_code,
            os.name AS origin_station, os.city AS origin_city,
            ds.name AS dest_station, ds.city AS dest_city,
            b.name AS bus_name, b.license_plate, b.operator_name, b.amenities,
            sl.name AS layout_name, sl.vehicle_type, sl.decks, sl.total_seats, sl.layout_json
     FROM trips t
     JOIN routes r ON r.id = t.route_id
     JOIN stations os ON os.id = r.origin_station_id
     JOIN stations ds ON ds.id = r.destination_station_id
     LEFT JOIN buses b ON b.id = t.bus_id
     LEFT JOIN seat_layouts sl ON sl.id = b.seat_layout_id
     WHERE t.id = $1`,
    [tripId]
  );
  if (!tripRes.rows.length) return null;
  const trip = tripRes.rows[0];

  const ticketsRes = await query(
    `SELECT bt.seat_code, bt.status, b.hold_expires_at, b.booking_code
     FROM booking_tickets bt
     JOIN bookings b ON b.id = bt.booking_id
     WHERE bt.trip_id = $1
       AND bt.status IN ('pending', 'paid', 'checked_in')`,
    [tripId]
  );

  const seatStatus = {};
  for (const tk of ticketsRes.rows) {
    if (tk.status === 'pending') {
      seatStatus[tk.seat_code] = 'held';
    } else {
      seatStatus[tk.seat_code] = 'sold';
    }
  }

  const layout = typeof trip.layout_json === 'string' ? JSON.parse(trip.layout_json) : trip.layout_json;
  const allSeats = extractSeatCodes(layout);
  const occupiedCount = Object.keys(seatStatus).length;

  return {
    trip,
    layout,
    seatStatus,
    totalSeats: allSeats.length,
    availableSeats: Math.max(0, allSeats.length - occupiedCount),
  };
}

async function validatePromotionCode(code, subtotal, dbClient = null) {
  if (!code) return { valid: false, discount: 0, promo: null };
  const clean = String(code).trim().toUpperCase();
  const exec = dbClient ? dbClient.query.bind(dbClient) : query;
  const res = await exec(
    `SELECT * FROM promotions
     WHERE code = $1 AND is_active = TRUE
       AND valid_from <= NOW() AND valid_to >= NOW()
       AND used_count < usage_limit`,
    [clean]
  );
  if (!res.rows.length) {
    return { valid: false, discount: 0, message: 'Mã khuyến mãi không tồn tại hoặc đã hết hạn.' };
  }
  const promo = res.rows[0];
  if (subtotal < promo.min_order_amount) {
    return {
      valid: false,
      discount: 0,
      message: `Đơn tối thiểu ${promo.min_order_amount.toLocaleString('vi-VN')}đ để áp dụng mã ${clean}.`,
    };
  }
  let discount = 0;
  if (promo.discount_type === 'percent') {
    discount = Math.floor((subtotal * promo.discount_value) / 100);
    if (promo.max_discount) discount = Math.min(discount, promo.max_discount);
  } else {
    discount = promo.discount_value;
  }
  discount = Math.min(discount, subtotal);
  return { valid: true, discount, promo, message: `Áp dụng mã ${clean} thành công (-${discount.toLocaleString('vi-VN')}đ).` };
}

async function createBookingHold({
  tripId,
  userId,
  seatCodes,
  contactName,
  contactEmail,
  contactPhone,
  pickupStopId,
  dropoffStopId,
  promotionCode,
  passengers = [],
}) {
  await expireStaleHolds();

  const cleanSeats = [...new Set((seatCodes || []).map((s) => String(s).trim().toUpperCase()).filter(Boolean))];
  if (!cleanSeats.length) {
    throw new Error('Vui lòng chọn ít nhất 1 ghế.');
  }
  if (cleanSeats.length > 6) {
    throw new Error('Mỗi lần đặt tối đa 6 ghế.');
  }

  return withTransaction(async (client) => {
    const tripRes = await client.query(
      `SELECT t.*, b.seat_layout_id, sl.layout_json
       FROM trips t
       JOIN buses b ON b.id = t.bus_id
       JOIN seat_layouts sl ON sl.id = b.seat_layout_id
       WHERE t.id = $1`,
      [tripId]
    );
    if (!tripRes.rows.length) throw new Error('Không tìm thấy chuyến xe.');
    const trip = tripRes.rows[0];
    if (trip.status !== 'active') {
      throw new Error('Chuyến xe này hiện không ở trạng thái mở bán.');
    }

    const validSeats = new Set(extractSeatCodes(trip.layout_json));
    for (const s of cleanSeats) {
      if (!validSeats.has(s)) {
        throw new Error(`Mã ghế ${s} không hợp lệ trên sơ đồ xe này.`);
      }
    }

    // Kiểm tra xung đột ghế trong transaction
    const takenRes = await client.query(
      `SELECT seat_code FROM booking_tickets
       WHERE trip_id = $1 AND seat_code = ANY($2::varchar[])
         AND status IN ('pending', 'paid', 'checked_in')`,
      [tripId, cleanSeats]
    );
    if (takenRes.rows.length > 0) {
      const takenList = takenRes.rows.map((r) => r.seat_code).join(', ');
      throw new Error(`Ghế ${takenList} vừa được hành khách khác chọn/mua. Vui lòng chọn ghế khác.`);
    }

    const subtotal = cleanSeats.length * Number(trip.price);
    let discountAmount = 0;
    let appliedPromo = null;

    if (promotionCode && String(promotionCode).trim()) {
      const promoCheck = await validatePromotionCode(promotionCode, subtotal, client);
      if (promoCheck.valid) {
        discountAmount = promoCheck.discount;
        appliedPromo = promoCheck.promo.code;
        await client.query('UPDATE promotions SET used_count = used_count + 1 WHERE id = $1', [promoCheck.promo.id]);
      }
    }

    const totalAmount = Math.max(0, subtotal - discountAmount);
    const holdExpiresAt = new Date(Date.now() + SEAT_HOLD_MINUTES * 60 * 1000);
    const bookingCode = generateBookingCode();

    const bRes = await client.query(
      `INSERT INTO bookings (
         booking_code, trip_id, user_id, contact_name, contact_email, contact_phone,
         pickup_stop_id, dropoff_stop_id, promotion_code, subtotal_amount, discount_amount,
         total_amount, status, hold_expires_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'pending',$13)
       RETURNING *`,
      [
        bookingCode,
        tripId,
        userId || null,
        contactName,
        contactEmail,
        contactPhone,
        pickupStopId ? Number(pickupStopId) : null,
        dropoffStopId ? Number(dropoffStopId) : null,
        appliedPromo,
        subtotal,
        discountAmount,
        totalAmount,
        holdExpiresAt.toISOString(),
      ]
    );
    const booking = bRes.rows[0];

    for (let i = 0; i < cleanSeats.length; i++) {
      const seat = cleanSeats[i];
      const pax = passengers[i] || {};
      const ticketCode = generateTicketCode(bookingCode, seat);
      await client.query(
        `INSERT INTO booking_tickets (booking_id, trip_id, ticket_code, seat_code, passenger_name, passenger_phone, price, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'pending')`,
        [
          booking.id,
          tripId,
          ticketCode,
          seat,
          (pax.name || contactName).trim(),
          (pax.phone || contactPhone).trim(),
          trip.price,
        ]
      );
    }

    return booking;
  });
}

async function completeSimulatedPayment(bookingCode, method, outcome = 'success') {
  await expireStaleHolds();

  const bRes = await query(
    `SELECT b.*, t.departure_time, t.arrival_time, t.trip_code,
            r.name AS route_name, bus.name AS bus_name, bus.license_plate
     FROM bookings b
     JOIN trips t ON t.id = b.trip_id
     JOIN routes r ON r.id = t.route_id
     LEFT JOIN buses bus ON bus.id = t.bus_id
     WHERE b.booking_code = $1`,
    [bookingCode]
  );
  if (!bRes.rows.length) throw new Error('Không tìm thấy đơn đặt chỗ.');
  const booking = bRes.rows[0];

  if (booking.status === 'paid') {
    return { status: 'paid', booking };
  }
  if (booking.status !== 'pending') {
    throw new Error(`Đơn đặt chỗ đang ở trạng thái "${booking.status}", không thể thanh toán.`);
  }
  if (booking.hold_expires_at && new Date(booking.hold_expires_at) < new Date()) {
    await query("UPDATE bookings SET status = 'expired', updated_at = NOW() WHERE id = $1", [booking.id]);
    await query("UPDATE booking_tickets SET status = 'expired' WHERE booking_id = $1", [booking.id]);
    throw new Error('Đã quá 10 phút giữ ghế. Vui lòng đặt lại chuyến xe.');
  }

  const payMethod = ['vnpay_sim', 'momo_sim', 'card_sim'].includes(method) ? method : 'vnpay_sim';
  const txRef = `TXN-${bookingCode}-${Date.now().toString().slice(-6)}`;

  if (outcome !== 'success') {
    await query(
      `INSERT INTO payments (booking_id, transaction_ref, method, amount, status, gateway_response)
       VALUES ($1,$2,$3,$4,'failed',$5::jsonb)`,
      [booking.id, txRef, payMethod, booking.total_amount, JSON.stringify({ code: '99', message: 'Giả lập thanh toán thất bại' })]
    );
    return { status: 'failed', booking };
  }

  await withTransaction(async (client) => {
    await client.query(
      `UPDATE bookings SET status = 'paid', hold_expires_at = NULL, updated_at = NOW() WHERE id = $1`,
      [booking.id]
    );
    await client.query(
      `UPDATE booking_tickets SET status = 'paid' WHERE booking_id = $1 AND status = 'pending'`,
      [booking.id]
    );
    await client.query(
      `INSERT INTO payments (booking_id, transaction_ref, method, amount, status, gateway_response, paid_at)
       VALUES ($1,$2,$3,$4,'success',$5::jsonb,NOW())`,
      [booking.id, txRef, payMethod, booking.total_amount, JSON.stringify({ code: '00', message: 'Thanh toán giả lập thành công' })]
    );
  });

  const tickets = (await query('SELECT * FROM booking_tickets WHERE booking_id = $1 ORDER BY seat_code', [booking.id])).rows;
  await sendETicketEmail(booking, booking, tickets);

  return { status: 'paid', booking, tickets };
}

async function cancelBooking(bookingCode, { reason = '', forceByAdmin = false } = {}) {
  await expireStaleHolds();

  const bRes = await query(
    `SELECT b.*, t.departure_time, t.status AS trip_status
     FROM bookings b
     JOIN trips t ON t.id = b.trip_id
     WHERE b.booking_code = $1`,
    [bookingCode]
  );
  if (!bRes.rows.length) throw new Error('Không tìm thấy mã đặt chỗ.');
  const booking = bRes.rows[0];

  if (booking.status === 'cancelled') {
    return { booking, message: 'Đơn đặt chỗ đã được hủy trước đó.' };
  }
  if (booking.status === 'expired') {
    throw new Error('Đơn đặt chỗ đã hết hạn giữ ghế.');
  }

  // Kiểm tra vé đã soát vé chưa
  const checkedRes = await query(
    "SELECT COUNT(*)::int AS cnt FROM booking_tickets WHERE booking_id = $1 AND status = 'checked_in'",
    [booking.id]
  );
  if (checkedRes.rows[0].cnt > 0 && !forceByAdmin) {
    throw new Error('Vé đã được soát vé (check-in), không thể hủy.');
  }

  let refundAmount = 0;
  if (booking.status === 'paid') {
    const hoursUntilDeparture = (new Date(booking.departure_time).getTime() - Date.now()) / (3600 * 1000);
    if (!forceByAdmin && hoursUntilDeparture < CANCEL_HOURS_BEFORE) {
      throw new Error(
        `Theo chính sách, chỉ hỗ trợ hủy vé trực tuyến trước giờ khởi hành ít nhất ${CANCEL_HOURS_BEFORE} giờ (hiện còn ${Math.max(0, hoursUntilDeparture).toFixed(1)} giờ).`
      );
    }
    refundAmount = Number(booking.total_amount);
  }

  await withTransaction(async (client) => {
    await client.query(
      `UPDATE bookings
       SET status = 'cancelled', cancelled_at = NOW(), cancel_reason = $1, refund_amount = $2, updated_at = NOW()
       WHERE id = $3`,
      [reason || (forceByAdmin ? 'Hủy bởi quản trị viên' : 'Khách hàng hủy vé'), refundAmount, booking.id]
    );
    await client.query(
      `UPDATE booking_tickets SET status = 'cancelled' WHERE booking_id = $1`,
      [booking.id]
    );
    if (refundAmount > 0) {
      await client.query(
        `UPDATE payments SET status = 'refunded' WHERE booking_id = $1 AND status = 'success'`,
        [booking.id]
      );
    }
  });

  const updated = { ...booking, status: 'cancelled', refund_amount: refundAmount };
  await sendCancellationEmail(updated, reason);

  return {
    booking: updated,
    message:
      refundAmount > 0
        ? `Hủy vé thành công! Số tiền hoàn lại: ${refundAmount.toLocaleString('vi-VN')}đ.`
        : 'Đã hủy giữ ghế thành công.',
  };
}

async function cancelEntireTripWithRefund(tripId, reason = 'Nhà xe hủy chuyến (hoàn 100%)') {
  await expireStaleHolds();
  const bookingsRes = await query(
    `SELECT booking_code FROM bookings WHERE trip_id = $1 AND status IN ('pending', 'paid')`,
    [tripId]
  );
  for (const row of bookingsRes.rows) {
    await cancelBooking(row.booking_code, { reason, forceByAdmin: true });
  }
  await query("UPDATE trips SET status = 'cancelled', updated_at = NOW() WHERE id = $1", [tripId]);
  return bookingsRes.rows.length;
}

module.exports = {
  SEAT_HOLD_MINUTES,
  CANCEL_HOURS_BEFORE,
  expireStaleHolds,
  getTripSeatMap,
  validatePromotionCode,
  createBookingHold,
  completeSimulatedPayment,
  cancelBooking,
  cancelEntireTripWithRefund,
};
