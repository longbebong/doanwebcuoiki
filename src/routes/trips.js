const express = require('express');
const { query } = require('../db/pool');
const { requireRole } = require('../middleware/auth');
const { expireStaleHolds, cancelEntireTripWithRefund } = require('../services/bookingService');

const publicTripsRouter = express.Router();
const adminTripsRouter = express.Router();

// Helper truy vấn danh sách chuyến kèm số ghế trống (dùng chung cho SSR & AJAX)
async function searchActiveTrips({ from = '', to = '', date = '', vehicleType = '', timeSlot = '', maxPrice = '', sort = 'departure_asc' }) {
  await expireStaleHolds();

  const params = [];
  const where = ["t.status = 'active'", 't.departure_time >= NOW()'];

  if (from && from.trim()) {
    params.push(`%${from.trim()}%`);
    where.push(`(os.city ILIKE $${params.length} OR os.name ILIKE $${params.length} OR os.province ILIKE $${params.length})`);
  }
  if (to && to.trim()) {
    params.push(`%${to.trim()}%`);
    where.push(`(ds.city ILIKE $${params.length} OR ds.name ILIKE $${params.length} OR ds.province ILIKE $${params.length})`);
  }
  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date.trim())) {
    params.push(date.trim());
    where.push(`TO_CHAR(t.departure_time AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') = $${params.length}`);
  }
  if (vehicleType && ['sleeper', 'limousine', 'seater'].includes(vehicleType)) {
    params.push(vehicleType);
    where.push(`sl.vehicle_type = $${params.length}`);
  }
  if (maxPrice && Number(maxPrice) > 0) {
    params.push(Number(maxPrice));
    where.push(`t.price <= $${params.length}`);
  }
  if (timeSlot === 'morning') {
    where.push(`EXTRACT(HOUR FROM t.departure_time AT TIME ZONE 'Asia/Ho_Chi_Minh') BETWEEN 5 AND 11`);
  } else if (timeSlot === 'afternoon') {
    where.push(`EXTRACT(HOUR FROM t.departure_time AT TIME ZONE 'Asia/Ho_Chi_Minh') BETWEEN 12 AND 17`);
  } else if (timeSlot === 'evening') {
    where.push(`(EXTRACT(HOUR FROM t.departure_time AT TIME ZONE 'Asia/Ho_Chi_Minh') >= 18 OR EXTRACT(HOUR FROM t.departure_time AT TIME ZONE 'Asia/Ho_Chi_Minh') < 5)`);
  }

  let orderBy = 't.departure_time ASC';
  if (sort === 'departure_desc') orderBy = 't.departure_time DESC';
  else if (sort === 'price_asc') orderBy = 't.price ASC';
  else if (sort === 'price_desc') orderBy = 't.price DESC';
  else if (sort === 'seats_desc') orderBy = 'available_seats DESC';

  const sql = `
    SELECT t.id, t.trip_code, t.departure_time, t.arrival_time, t.price, t.status,
           r.name AS route_name, r.code AS route_code, r.distance_km, r.estimated_duration_min,
           os.name AS origin_station, os.city AS origin_city,
           ds.name AS dest_station, ds.city AS dest_city,
           b.name AS bus_name, b.license_plate, b.operator_name, b.amenities,
           sl.name AS layout_name, sl.vehicle_type, sl.total_seats,
           (sl.total_seats - COALESCE(occ.occupied_count, 0))::int AS available_seats
    FROM trips t
    JOIN routes r ON r.id = t.route_id
    JOIN stations os ON os.id = r.origin_station_id
    JOIN stations ds ON ds.id = r.destination_station_id
    JOIN buses b ON b.id = t.bus_id
    JOIN seat_layouts sl ON sl.id = b.seat_layout_id
    LEFT JOIN (
      SELECT trip_id, COUNT(*)::int AS occupied_count
      FROM booking_tickets
      WHERE status IN ('pending', 'paid', 'checked_in')
      GROUP BY trip_id
    ) occ ON occ.trip_id = t.id
    WHERE ${where.join(' AND ')}
    ORDER BY ${orderBy}
  `;

  const res = await query(sql, params);
  return res.rows;
}

// ==================== PUBLIC PAGES (Module 3 - Thành viên 3) ====================
publicTripsRouter.get('/', async (req, res, next) => {
  try {
    const [popularRoutes, latestArticles, promotions, upcomingTrips] = await Promise.all([
      query(
        `SELECT r.*, os.city AS origin_city, ds.city AS dest_city,
                (SELECT COUNT(*)::int FROM trips t WHERE t.route_id = r.id AND t.status = 'active' AND t.departure_time >= NOW()) AS active_trips
         FROM routes r
         JOIN stations os ON os.id = r.origin_station_id
         JOIN stations ds ON ds.id = r.destination_station_id
         WHERE r.is_active = TRUE
         ORDER BY active_trips DESC, r.id ASC
         LIMIT 6`
      ),
      query('SELECT * FROM articles WHERE is_published = TRUE ORDER BY published_at DESC LIMIT 3'),
      query('SELECT * FROM promotions WHERE is_active = TRUE AND valid_to >= NOW() ORDER BY created_at DESC LIMIT 3'),
      searchActiveTrips({}),
    ]);

    res.render('home', {
      title: 'Trang chủ — Đặt vé xe khách liên tỉnh',
      popularRoutes: popularRoutes.rows,
      latestArticles: latestArticles.rows,
      promotions: promotions.rows,
      upcomingTrips: upcomingTrips.slice(0, 6),
    });
  } catch (err) {
    next(err);
  }
});

// AJAX Autocomplete điểm đi / điểm đến
publicTripsRouter.get('/api/stations/suggest', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    const params = [];
    let where = 'WHERE is_active = TRUE';
    if (q) {
      params.push(`%${q}%`);
      where += ` AND (city ILIKE $1 OR name ILIKE $1 OR province ILIKE $1)`;
    }
    const rows = (
      await query(
        `SELECT DISTINCT city, province, name FROM stations ${where} ORDER BY city, name LIMIT 12`,
        params
      )
    ).rows;
    res.json({ ok: true, items: rows });
  } catch (err) {
    next(err);
  }
});

// Trang tìm kiếm chuyến (SSR)
publicTripsRouter.get('/trips/search', async (req, res, next) => {
  try {
    const filters = {
      from: String(req.query.from || '').trim(),
      to: String(req.query.to || '').trim(),
      date: String(req.query.date || '').trim(),
      vehicleType: String(req.query.vehicleType || '').trim(),
      timeSlot: String(req.query.timeSlot || '').trim(),
      maxPrice: String(req.query.maxPrice || '').trim(),
      sort: String(req.query.sort || 'departure_asc').trim(),
    };
    const trips = await searchActiveTrips(filters);
    res.render('trips/search', {
      title: 'Tìm chuyến xe',
      trips,
      filters,
    });
  } catch (err) {
    next(err);
  }
});

// AJAX tìm kiếm, lọc và sắp xếp chuyến xe
publicTripsRouter.get('/api/trips/search', async (req, res, next) => {
  try {
    const filters = {
      from: String(req.query.from || '').trim(),
      to: String(req.query.to || '').trim(),
      date: String(req.query.date || '').trim(),
      vehicleType: String(req.query.vehicleType || '').trim(),
      timeSlot: String(req.query.timeSlot || '').trim(),
      maxPrice: String(req.query.maxPrice || '').trim(),
      sort: String(req.query.sort || 'departure_asc').trim(),
    };
    const trips = await searchActiveTrips(filters);
    res.json({ ok: true, count: trips.length, trips });
  } catch (err) {
    next(err);
  }
});

// Chi tiết chuyến xe
publicTripsRouter.get('/trips/:id', async (req, res, next) => {
  try {
    await expireStaleHolds();
    const tripId = Number(req.params.id);
    if (!Number.isInteger(tripId)) {
      return res.status(404).render('errors/404', { title: 'Không tìm thấy chuyến xe' });
    }
    const tRes = await query(
      `SELECT t.*, r.name AS route_name, r.code AS route_code, r.distance_km, r.estimated_duration_min, r.description AS route_desc,
              os.name AS origin_station, os.city AS origin_city, os.address AS origin_address,
              ds.name AS dest_station, ds.city AS dest_city, ds.address AS dest_address,
              b.name AS bus_name, b.license_plate, b.operator_name, b.amenities,
              sl.name AS layout_name, sl.vehicle_type, sl.total_seats,
              (sl.total_seats - COALESCE((
                SELECT COUNT(*)::int FROM booking_tickets bt
                WHERE bt.trip_id = t.id AND bt.status IN ('pending', 'paid', 'checked_in')
              ), 0))::int AS available_seats
       FROM trips t
       JOIN routes r ON r.id = t.route_id
       JOIN stations os ON os.id = r.origin_station_id
       JOIN stations ds ON ds.id = r.destination_station_id
       LEFT JOIN buses b ON b.id = t.bus_id
       LEFT JOIN seat_layouts sl ON sl.id = b.seat_layout_id
       WHERE t.id = $1`,
      [tripId]
    );
    if (!tRes.rows.length) {
      return res.status(404).render('errors/404', { title: 'Không tìm thấy chuyến xe' });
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
    const policies = (await query('SELECT * FROM policies WHERE is_published = TRUE ORDER BY sort_order')).rows;

    res.render('trips/detail', {
      title: `Chi tiết chuyến ${tRes.rows[0].trip_code}`,
      trip: tRes.rows[0],
      stops,
      policies,
    });
  } catch (err) {
    next(err);
  }
});

// ==================== ADMIN TRIPS & LIFECYCLE ====================
adminTripsRouter.use(requireRole('admin'));

adminTripsRouter.get('/', async (req, res, next) => {
  try {
    const statusFilter = String(req.query.status || '').trim();
    const params = [];
    let where = '';
    if (statusFilter && ['draft', 'active', 'departed', 'completed', 'cancelled'].includes(statusFilter)) {
      params.push(statusFilter);
      where = 'WHERE t.status = $1';
    }

    const [tripsRes, routesRes, busesRes, stopPointsRes] = await Promise.all([
      query(
        `SELECT t.*, r.name AS route_name, r.code AS route_code,
                b.name AS bus_name, b.license_plate, sl.total_seats,
                (SELECT COUNT(*)::int FROM trip_stops ts WHERE ts.trip_id = t.id) AS stop_count,
                (SELECT COUNT(*)::int FROM booking_tickets bt WHERE bt.trip_id = t.id AND bt.status IN ('paid','checked_in')) AS sold_seats
         FROM trips t
         JOIN routes r ON r.id = t.route_id
         LEFT JOIN buses b ON b.id = t.bus_id
         LEFT JOIN seat_layouts sl ON sl.id = b.seat_layout_id
         ${where}
         ORDER BY t.departure_time DESC`,
        params
      ),
      query('SELECT * FROM routes WHERE is_active = TRUE ORDER BY name'),
      query("SELECT b.*, sl.total_seats, sl.name AS layout_name FROM buses b JOIN seat_layouts sl ON sl.id = b.seat_layout_id WHERE b.status = 'active' ORDER BY b.name"),
      query('SELECT sp.*, s.city FROM stop_points sp JOIN stations s ON s.id = sp.station_id WHERE sp.is_active = TRUE ORDER BY s.city, sp.name'),
    ]);

    res.render('admin/trips', {
      title: 'Quản lý chuyến xe & lịch chạy',
      layout: 'admin',
      trips: tripsRes.rows,
      routes: routesRes.rows,
      buses: busesRes.rows,
      stopPoints: stopPointsRes.rows,
      statusFilter,
    });
  } catch (err) {
    next(err);
  }
});

// Helper tạo 1 chuyến và tự động sao chép điểm dừng từ route_stops
async function createTripRecord({ routeId, busId, departureDate, price, status = 'draft', notes = '', userId }) {
  const rRes = await query('SELECT * FROM routes WHERE id = $1', [routeId]);
  if (!rRes.rows.length) throw new Error('Tuyến đường không tồn tại.');
  const route = rRes.rows[0];
  const dep = new Date(departureDate);
  if (Number.isNaN(dep.getTime())) throw new Error('Thời gian khởi hành không hợp lệ.');
  const arr = new Date(dep.getTime() + Number(route.estimated_duration_min) * 60 * 1000);
  const code = `VB-${route.code}-${Date.now().toString().slice(-5)}${Math.floor(Math.random() * 90 + 10)}`;

  const tRes = await query(
    `INSERT INTO trips (trip_code, route_id, bus_id, departure_time, arrival_time, price, status, notes, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
    [
      code,
      route.id,
      busId ? Number(busId) : null,
      dep.toISOString(),
      arr.toISOString(),
      Number(price || route.base_price),
      status,
      notes,
      userId,
    ]
  );
  const tripId = tRes.rows[0].id;

  const rStops = (await query('SELECT * FROM route_stops WHERE route_id = $1 ORDER BY stop_order', [route.id])).rows;
  for (const rs of rStops) {
    const sTime = new Date(dep.getTime() + Number(rs.offset_minutes) * 60 * 1000);
    await query(
      `INSERT INTO trip_stops (trip_id, stop_point_id, stop_order, scheduled_time, stop_role)
       VALUES ($1,$2,$3,$4,$5)`,
      [tripId, rs.stop_point_id, rs.stop_order, sTime.toISOString(), rs.stop_role]
    );
  }
  return tripId;
}

adminTripsRouter.post('/create', async (req, res, next) => {
  try {
    const { route_id, bus_id, departure_time, price, notes, activate_now } = req.body;
    const tripId = await createTripRecord({
      routeId: Number(route_id),
      busId: bus_id ? Number(bus_id) : null,
      departureDate: departure_time,
      price: Number(price),
      status: 'draft',
      notes: (notes || '').trim(),
      userId: req.session.user.id,
    });

    if (activate_now === 'on') {
      const stopCount = (await query('SELECT COUNT(*)::int AS cnt FROM trip_stops WHERE trip_id = $1', [tripId])).rows[0].cnt;
      if (bus_id && stopCount >= 2) {
        await query("UPDATE trips SET status = 'active' WHERE id = $1", [tripId]);
        req.flash('success', 'Đã tạo chuyến xe và mở bán (active) thành công!');
      } else {
        req.flash('warning', 'Đã tạo chuyến ở trạng thái Bản nháp (cần gán xe và tối thiểu 2 điểm dừng trước khi mở bán).');
      }
    } else {
      req.flash('success', 'Đã tạo chuyến xe ở trạng thái Bản nháp (draft).');
    }
    res.redirect('/admin/trips');
  } catch (err) {
    req.flash('error', err.message || 'Không thể tạo chuyến xe.');
    res.redirect('/admin/trips');
  }
});

// Lập lịch chuyến hàng loạt theo khoảng ngày
adminTripsRouter.post('/schedule-batch', async (req, res, next) => {
  try {
    const { route_id, bus_id, start_date, days_count, departure_hour, price } = req.body;
    const count = Math.min(Math.max(Number(days_count || 3), 1), 14);
    const hourStr = departure_hour || '08:00';
    let created = 0;

    for (let i = 0; i < count; i++) {
      const base = new Date(`${start_date}T${hourStr}:00+07:00`);
      if (Number.isNaN(base.getTime())) break;
      base.setDate(base.getDate() + i);
      const tripId = await createTripRecord({
        routeId: Number(route_id),
        busId: bus_id ? Number(bus_id) : null,
        departureDate: base.toISOString(),
        price: Number(price),
        status: 'draft',
        notes: 'Lập lịch hàng loạt',
        userId: req.session.user.id,
      });
      const stopCount = (await query('SELECT COUNT(*)::int AS cnt FROM trip_stops WHERE trip_id = $1', [tripId])).rows[0].cnt;
      if (bus_id && stopCount >= 2) {
        await query("UPDATE trips SET status = 'active' WHERE id = $1", [tripId]);
      }
      created++;
    }
    req.flash('success', `Đã lập lịch thành công ${created} chuyến xe.`);
    res.redirect('/admin/trips');
  } catch (err) {
    req.flash('error', err.message || 'Lỗi khi lập lịch hàng loạt.');
    res.redirect('/admin/trips');
  }
});

// Cập nhật gán xe cho chuyến (chỉ khi draft)
adminTripsRouter.post('/:id/assign-bus', async (req, res, next) => {
  try {
    const tripId = Number(req.params.id);
    const busId = Number(req.body.bus_id);
    await query('UPDATE trips SET bus_id = $1, updated_at = NOW() WHERE id = $2', [busId, tripId]);
    req.flash('success', 'Đã gán xe cho chuyến.');
    res.redirect('/admin/trips');
  } catch (err) {
    next(err);
  }
});

// Chuyển trạng thái theo đúng sơ đồ vòng đời Trip Lifecycle (Hình 1)
adminTripsRouter.post('/:id/transition', async (req, res, next) => {
  try {
    const tripId = Number(req.params.id);
    const nextStatus = String(req.body.next_status || '');
    const tRes = await query('SELECT * FROM trips WHERE id = $1', [tripId]);
    if (!tRes.rows.length) {
      req.flash('error', 'Không tìm thấy chuyến xe.');
      return res.redirect('/admin/trips');
    }
    const trip = tRes.rows[0];

    const allowed = {
      draft: ['active'],
      active: ['departed', 'cancelled'],
      departed: ['completed'],
      completed: [],
      cancelled: [],
    };

    if (!allowed[trip.status] || !allowed[trip.status].includes(nextStatus)) {
      req.flash('error', `Không thể chuyển chuyến từ trạng thái "${trip.status}" sang "${nextStatus}".`);
      return res.redirect('/admin/trips');
    }

    if (trip.status === 'draft' && nextStatus === 'active') {
      const stopCount = (await query('SELECT COUNT(*)::int AS cnt FROM trip_stops WHERE trip_id = $1', [tripId])).rows[0].cnt;
      if (!trip.bus_id || stopCount < 2) {
        req.flash('error', 'Chuyến phải được gán xe và có ít nhất 2 điểm dừng trước khi mở bán (active).');
        return res.redirect('/admin/trips');
      }
      await query("UPDATE trips SET status = 'active', updated_at = NOW() WHERE id = $1", [tripId]);
      req.flash('success', `Chuyến ${trip.trip_code} đã chuyển sang Đang mở bán (active).`);
    } else if (trip.status === 'active' && nextStatus === 'cancelled') {
      const refundedCount = await cancelEntireTripWithRefund(tripId, 'Nhà xe hủy chuyến — hoàn tiền 100%');
      req.flash('warning', `Đã hủy chuyến ${trip.trip_code} và tự động hủy/hoàn 100% cho ${refundedCount} đơn đặt chỗ.`);
    } else {
      await query('UPDATE trips SET status = $1, updated_at = NOW() WHERE id = $2', [nextStatus, tripId]);
      req.flash('success', `Đã cập nhật trạng thái chuyến ${trip.trip_code} sang "${nextStatus}".`);
    }
    res.redirect('/admin/trips');
  } catch (err) {
    next(err);
  }
});

module.exports = {
  publicTripsRouter,
  adminTripsRouter,
  searchActiveTrips,
};
