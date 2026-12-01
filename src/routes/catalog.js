const express = require('express');
const { query } = require('../db/pool');
const { requireRole } = require('../middleware/auth');
const { slugify, extractSeatCodes } = require('../utils/format');

const adminCatalogRouter = express.Router();
adminCatalogRouter.use(requireRole('admin'));

// ==================== BẾN XE & ĐIỂM ĐÓN/TRẢ ====================
adminCatalogRouter.get('/stations', async (req, res, next) => {
  try {
    const stations = (await query('SELECT * FROM stations ORDER BY city, name')).rows;
    const stopPoints = (
      await query(
        `SELECT sp.*, s.name AS station_name, s.city
         FROM stop_points sp
         JOIN stations s ON s.id = sp.station_id
         ORDER BY s.city, sp.name`
      )
    ).rows;
    res.render('admin/stations', {
      title: 'Quản lý bến xe & điểm đón/trả',
      layout: 'admin',
      stations,
      stopPoints,
    });
  } catch (err) {
    next(err);
  }
});

adminCatalogRouter.post('/stations/create', async (req, res, next) => {
  try {
    const { name, city, province, address, phone } = req.body;
    if (!name || !city || !address) {
      req.flash('error', 'Vui lòng nhập đầy đủ tên bến xe, thành phố và địa chỉ.');
      return res.redirect('/admin/stations');
    }
    await query(
      'INSERT INTO stations (name, city, province, address, phone) VALUES ($1,$2,$3,$4,$5)',
      [name.trim(), city.trim(), (province || city).trim(), address.trim(), (phone || '').trim()]
    );
    req.flash('success', `Đã thêm bến xe "${name.trim()}".`);
    res.redirect('/admin/stations');
  } catch (err) {
    next(err);
  }
});

adminCatalogRouter.post('/stations/:id/toggle', async (req, res, next) => {
  try {
    await query('UPDATE stations SET is_active = NOT is_active WHERE id = $1', [req.params.id]);
    req.flash('success', 'Đã cập nhật trạng thái bến xe.');
    res.redirect('/admin/stations');
  } catch (err) {
    next(err);
  }
});

adminCatalogRouter.post('/stop-points/create', async (req, res, next) => {
  try {
    const { station_id, name, address, stop_type } = req.body;
    if (!station_id || !name || !address) {
      req.flash('error', 'Vui lòng nhập đầy đủ thông tin điểm đón/trả.');
      return res.redirect('/admin/stations');
    }
    const type = ['pickup', 'dropoff', 'both'].includes(stop_type) ? stop_type : 'both';
    await query(
      'INSERT INTO stop_points (station_id, name, address, stop_type) VALUES ($1,$2,$3,$4)',
      [Number(station_id), name.trim(), address.trim(), type]
    );
    req.flash('success', `Đã thêm điểm đón/trả "${name.trim()}".`);
    res.redirect('/admin/stations');
  } catch (err) {
    next(err);
  }
});

adminCatalogRouter.post('/stop-points/:id/delete', async (req, res, next) => {
  try {
    await query('DELETE FROM stop_points WHERE id = $1', [req.params.id]);
    req.flash('success', 'Đã xóa điểm đón/trả.');
    res.redirect('/admin/stations');
  } catch (err) {
    req.flash('error', 'Không thể xóa điểm dừng đang được sử dụng trong tuyến hoặc chuyến.');
    res.redirect('/admin/stations');
  }
});

// ==================== TUYẾN ĐƯỜNG & ĐIỂM DỪNG ====================
adminCatalogRouter.get('/routes', async (req, res, next) => {
  try {
    const routes = (
      await query(
        `SELECT r.*, os.name AS origin_name, os.city AS origin_city,
                ds.name AS dest_name, ds.city AS dest_city,
                (SELECT COUNT(*)::int FROM route_stops rs WHERE rs.route_id = r.id) AS stop_count
         FROM routes r
         JOIN stations os ON os.id = r.origin_station_id
         JOIN stations ds ON ds.id = r.destination_station_id
         ORDER BY r.created_at DESC`
      )
    ).rows;
    const stations = (await query('SELECT * FROM stations WHERE is_active = TRUE ORDER BY city, name')).rows;
    const stopPoints = (
      await query(
        `SELECT sp.*, s.name AS station_name, s.city FROM stop_points sp
         JOIN stations s ON s.id = sp.station_id WHERE sp.is_active = TRUE ORDER BY s.city, sp.name`
      )
    ).rows;
    const routeStops = (
      await query(
        `SELECT rs.*, sp.name AS stop_name, s.city
         FROM route_stops rs
         JOIN stop_points sp ON sp.id = rs.stop_point_id
         JOIN stations s ON s.id = sp.station_id
         ORDER BY rs.route_id, rs.stop_order`
      )
    ).rows;

    res.render('admin/routes', {
      title: 'Quản lý tuyến đường & điểm dừng',
      layout: 'admin',
      routes,
      stations,
      stopPoints,
      routeStops,
    });
  } catch (err) {
    next(err);
  }
});

adminCatalogRouter.post('/routes/create', async (req, res, next) => {
  try {
    const { code, name, origin_station_id, destination_station_id, distance_km, estimated_duration_min, base_price, description } = req.body;
    if (!code || !name || !origin_station_id || !destination_station_id) {
      req.flash('error', 'Vui lòng nhập đầy đủ mã tuyến, tên tuyến, bến đi và bến đến.');
      return res.redirect('/admin/routes');
    }
    if (origin_station_id === destination_station_id) {
      req.flash('error', 'Bến đi và bến đến không được trùng nhau.');
      return res.redirect('/admin/routes');
    }
    await query(
      `INSERT INTO routes (code, name, origin_station_id, destination_station_id, distance_km, estimated_duration_min, base_price, description)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        code.trim().toUpperCase(),
        name.trim(),
        Number(origin_station_id),
        Number(destination_station_id),
        Number(distance_km || 100),
        Number(estimated_duration_min || 180),
        Number(base_price || 200000),
        (description || '').trim(),
      ]
    );
    req.flash('success', `Đã thêm tuyến đường "${name.trim()}".`);
    res.redirect('/admin/routes');
  } catch (err) {
    req.flash('error', 'Không thể tạo tuyến (có thể mã tuyến đã tồn tại).');
    res.redirect('/admin/routes');
  }
});

adminCatalogRouter.post('/routes/:id/stops/add', async (req, res, next) => {
  try {
    const routeId = Number(req.params.id);
    const { stop_point_id, stop_order, offset_minutes, stop_role } = req.body;
    await query(
      'INSERT INTO route_stops (route_id, stop_point_id, stop_order, offset_minutes, stop_role) VALUES ($1,$2,$3,$4,$5)',
      [
        routeId,
        Number(stop_point_id),
        Number(stop_order || 1),
        Number(offset_minutes || 0),
        ['pickup', 'dropoff', 'both'].includes(stop_role) ? stop_role : 'both',
      ]
    );
    req.flash('success', 'Đã thêm điểm dừng vào tuyến.');
    res.redirect('/admin/routes');
  } catch (err) {
    next(err);
  }
});

adminCatalogRouter.post('/route-stops/:id/delete', async (req, res, next) => {
  try {
    await query('DELETE FROM route_stops WHERE id = $1', [req.params.id]);
    req.flash('success', 'Đã xóa điểm dừng khỏi tuyến.');
    res.redirect('/admin/routes');
  } catch (err) {
    next(err);
  }
});

// ==================== SƠ ĐỒ GHẾ & XE ====================
adminCatalogRouter.get('/buses', async (req, res, next) => {
  try {
    const layouts = (await query('SELECT * FROM seat_layouts ORDER BY id')).rows;
    const buses = (
      await query(
        `SELECT b.*, sl.name AS layout_name, sl.vehicle_type, sl.total_seats, sl.decks
         FROM buses b
         JOIN seat_layouts sl ON sl.id = b.seat_layout_id
         ORDER BY b.created_at DESC`
      )
    ).rows;
    res.render('admin/buses', {
      title: 'Quản lý sơ đồ ghế & đội xe',
      layout: 'admin',
      layouts,
      buses,
    });
  } catch (err) {
    next(err);
  }
});

adminCatalogRouter.post('/seat-layouts/create', async (req, res, next) => {
  try {
    const { name, vehicle_type, decks, rows_per_deck, cols_pattern, prefix_deck1, prefix_deck2, description } = req.body;
    const deckCount = Number(decks) === 2 ? 2 : 1;
    const rowsCount = Math.min(Math.max(Number(rows_per_deck || 6), 2), 12);
    const colsPerRow = cols_pattern === '2-2' ? 4 : cols_pattern === '1-1' ? 2 : 3;

    const makeDeck = (prefix, label) => {
      const rows = [];
      let idx = 1;
      for (let r = 0; r < rowsCount; r++) {
        if (colsPerRow === 4) {
          rows.push([
            `${prefix}${String(idx++).padStart(2, '0')}`,
            `${prefix}${String(idx++).padStart(2, '0')}`,
            null,
            `${prefix}${String(idx++).padStart(2, '0')}`,
            `${prefix}${String(idx++).padStart(2, '0')}`,
          ]);
        } else if (colsPerRow === 2) {
          rows.push([
            `${prefix}${String(idx++).padStart(2, '0')}`,
            null,
            `${prefix}${String(idx++).padStart(2, '0')}`,
          ]);
        } else {
          rows.push([
            `${prefix}${String(idx++).padStart(2, '0')}`,
            null,
            `${prefix}${String(idx++).padStart(2, '0')}`,
            null,
            `${prefix}${String(idx++).padStart(2, '0')}`,
          ]);
        }
      }
      return { name: label, rows };
    };

    const layoutDecks = [makeDeck((prefix_deck1 || 'A').trim(), deckCount === 2 ? 'Tầng dưới' : 'Khoang chính')];
    if (deckCount === 2) {
      layoutDecks.push(makeDeck((prefix_deck2 || 'B').trim(), 'Tầng trên'));
    }
    const layoutJson = { decks: layoutDecks };
    const totalSeats = extractSeatCodes(layoutJson).length;

    await query(
      `INSERT INTO seat_layouts (name, vehicle_type, decks, total_seats, layout_json, description)
       VALUES ($1,$2,$3,$4,$5::jsonb,$6)`,
      [
        name.trim(),
        ['sleeper', 'limousine', 'seater'].includes(vehicle_type) ? vehicle_type : 'sleeper',
        deckCount,
        totalSeats,
        JSON.stringify(layoutJson),
        (description || '').trim(),
      ]
    );
    req.flash('success', `Đã tạo sơ đồ ghế "${name.trim()}" (${totalSeats} ghế).`);
    res.redirect('/admin/buses');
  } catch (err) {
    req.flash('error', 'Không thể tạo sơ đồ ghế (tên sơ đồ có thể bị trùng).');
    res.redirect('/admin/buses');
  }
});

adminCatalogRouter.post('/buses/create', async (req, res, next) => {
  try {
    const { license_plate, name, operator_name, seat_layout_id, amenities } = req.body;
    if (!license_plate || !name || !seat_layout_id) {
      req.flash('error', 'Vui lòng nhập biển số, tên xe và chọn sơ đồ ghế.');
      return res.redirect('/admin/buses');
    }
    const amenList = String(amenities || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    await query(
      `INSERT INTO buses (license_plate, name, operator_name, seat_layout_id, amenities, status)
       VALUES ($1,$2,$3,$4,$5::jsonb,'active')`,
      [
        license_plate.trim().toUpperCase(),
        name.trim(),
        (operator_name || 'ViệtBus Express').trim(),
        Number(seat_layout_id),
        JSON.stringify(amenList),
      ]
    );
    req.flash('success', `Đã thêm xe "${name.trim()}" (${license_plate.trim().toUpperCase()}).`);
    res.redirect('/admin/buses');
  } catch (err) {
    req.flash('error', 'Không thể thêm xe (biển số có thể đã tồn tại).');
    res.redirect('/admin/buses');
  }
});

adminCatalogRouter.post('/buses/:id/status', async (req, res, next) => {
  try {
    const status = ['active', 'maintenance', 'inactive'].includes(req.body.status) ? req.body.status : 'active';
    await query('UPDATE buses SET status = $1 WHERE id = $2', [status, req.params.id]);
    req.flash('success', 'Đã cập nhật trạng thái xe.');
    res.redirect('/admin/buses');
  } catch (err) {
    next(err);
  }
});

// ==================== NỘI DUNG: TIN TỨC, KHUYẾN MÃI, FAQ, CHÍNH SÁCH ====================
adminCatalogRouter.get('/content', async (req, res, next) => {
  try {
    const [articles, promotions, faqs, policies] = await Promise.all([
      query('SELECT * FROM articles ORDER BY created_at DESC'),
      query('SELECT * FROM promotions ORDER BY created_at DESC'),
      query('SELECT * FROM faqs ORDER BY sort_order, id'),
      query('SELECT * FROM policies ORDER BY sort_order, id'),
    ]);
    res.render('admin/content', {
      title: 'Quản lý tin tức, khuyến mãi, FAQ & chính sách',
      layout: 'admin',
      articles: articles.rows,
      promotions: promotions.rows,
      faqs: faqs.rows,
      policies: policies.rows,
    });
  } catch (err) {
    next(err);
  }
});

adminCatalogRouter.post('/articles/create', async (req, res, next) => {
  try {
    const { title, summary, content, category, image_url } = req.body;
    const slug = `${slugify(title)}-${Date.now().toString().slice(-4)}`;
    await query(
      `INSERT INTO articles (title, slug, summary, content, category, image_url, author_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [
        title.trim(),
        slug,
        (summary || '').trim(),
        content.trim(),
        ['news', 'promotion', 'guide'].includes(category) ? category : 'news',
        (image_url || '').trim() || null,
        req.session.user.id,
      ]
    );
    req.flash('success', 'Đã đăng bài viết mới.');
    res.redirect('/admin/content');
  } catch (err) {
    next(err);
  }
});

adminCatalogRouter.post('/articles/:id/delete', async (req, res, next) => {
  try {
    await query('DELETE FROM articles WHERE id = $1', [req.params.id]);
    req.flash('success', 'Đã xóa bài viết.');
    res.redirect('/admin/content');
  } catch (err) {
    next(err);
  }
});

adminCatalogRouter.post('/promotions/create', async (req, res, next) => {
  try {
    const { code, title, description, discount_type, discount_value, max_discount, min_order_amount, valid_days, usage_limit } = req.body;
    const days = Number(valid_days || 30);
    await query(
      `INSERT INTO promotions (code, title, description, discount_type, discount_value, max_discount, min_order_amount, valid_from, valid_to, usage_limit)
       VALUES ($1,$2,$3,$4,$5,$6,$7,NOW(), NOW() + ($8 || ' days')::interval, $9)`,
      [
        code.trim().toUpperCase(),
        title.trim(),
        (description || '').trim(),
        discount_type === 'fixed' ? 'fixed' : 'percent',
        Number(discount_value || 10),
        Number(max_discount || 50000),
        Number(min_order_amount || 0),
        String(days),
        Number(usage_limit || 100),
      ]
    );
    req.flash('success', `Đã thêm mã khuyến mãi ${code.trim().toUpperCase()}.`);
    res.redirect('/admin/content');
  } catch (err) {
    req.flash('error', 'Không thể tạo mã khuyến mãi (mã có thể bị trùng).');
    res.redirect('/admin/content');
  }
});

adminCatalogRouter.post('/promotions/:id/toggle', async (req, res, next) => {
  try {
    await query('UPDATE promotions SET is_active = NOT is_active WHERE id = $1', [req.params.id]);
    req.flash('success', 'Đã đổi trạng thái khuyến mãi.');
    res.redirect('/admin/content');
  } catch (err) {
    next(err);
  }
});

adminCatalogRouter.post('/faqs/create', async (req, res, next) => {
  try {
    const { question, answer, category, sort_order } = req.body;
    await query(
      'INSERT INTO faqs (question, answer, category, sort_order) VALUES ($1,$2,$3,$4)',
      [question.trim(), answer.trim(), (category || 'Đặt vé').trim(), Number(sort_order || 1)]
    );
    req.flash('success', 'Đã thêm câu hỏi thường gặp (FAQ).');
    res.redirect('/admin/content');
  } catch (err) {
    next(err);
  }
});

adminCatalogRouter.post('/faqs/:id/delete', async (req, res, next) => {
  try {
    await query('DELETE FROM faqs WHERE id = $1', [req.params.id]);
    req.flash('success', 'Đã xóa câu hỏi FAQ.');
    res.redirect('/admin/content');
  } catch (err) {
    next(err);
  }
});

adminCatalogRouter.post('/policies/:id/update', async (req, res, next) => {
  try {
    await query('UPDATE policies SET title = $1, content = $2, updated_at = NOW() WHERE id = $3', [
      req.body.title.trim(),
      req.body.content.trim(),
      req.params.id,
    ]);
    req.flash('success', 'Đã cập nhật nội dung chính sách.');
    res.redirect('/admin/content');
  } catch (err) {
    next(err);
  }
});

module.exports = { adminCatalogRouter };
