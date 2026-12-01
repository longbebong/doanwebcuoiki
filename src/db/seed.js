const bcrypt = require('bcryptjs');
const { query, closePool } = require('./pool');
const { initDb } = require('./init');

function buildSleeper36Layout() {
  // 2 tầng x 6 hàng x 3 dãy (có lối đi null giữa) = 36 giường (A01-A18 tầng dưới, B01-B18 tầng trên)
  const makeDeck = (prefix, label) => {
    const rows = [];
    let idx = 1;
    for (let r = 0; r < 6; r++) {
      const s1 = `${prefix}${String(idx++).padStart(2, '0')}`;
      const s2 = `${prefix}${String(idx++).padStart(2, '0')}`;
      const s3 = `${prefix}${String(idx++).padStart(2, '0')}`;
      rows.push([s1, null, s2, null, s3]);
    }
    return { name: label, rows };
  };
  return {
    decks: [makeDeck('A', 'Tầng dưới'), makeDeck('B', 'Tầng trên')],
  };
}

function buildLimousine22Layout() {
  // 2 tầng x 11 phòng (A01-A11, B01-B11) = 22 phòng đôi/đơn VIP
  const makeDeck = (prefix, label) => {
    const rows = [];
    let idx = 1;
    for (let r = 0; r < 5; r++) {
      const s1 = `${prefix}${String(idx++).padStart(2, '0')}`;
      const s2 = `${prefix}${String(idx++).padStart(2, '0')}`;
      rows.push([s1, null, s2]);
    }
    rows.push([null, `${prefix}${String(idx++).padStart(2, '0')}`, null]);
    return { name: label, rows };
  };
  return {
    decks: [makeDeck('A', 'Tầng dưới VIP'), makeDeck('B', 'Tầng trên VIP')],
  };
}

function buildSeater28Layout() {
  // 1 tầng x 7 hàng x 4 ghế (2-lối đi-2) = 28 ghế
  const rows = [];
  let idx = 1;
  for (let r = 0; r < 7; r++) {
    const s1 = `G${String(idx++).padStart(2, '0')}`;
    const s2 = `G${String(idx++).padStart(2, '0')}`;
    const s3 = `G${String(idx++).padStart(2, '0')}`;
    const s4 = `G${String(idx++).padStart(2, '0')}`;
    rows.push([s1, s2, null, s3, s4]);
  }
  return {
    decks: [{ name: 'Khoang ghế ngồi', rows }],
  };
}

async function seedDb() {
  await initDb();

  const existingUsers = await query('SELECT COUNT(*)::int AS cnt FROM users');
  if (existingUsers.rows[0].cnt > 0) {
    console.log('[SEED] Dữ liệu mẫu đã tồn tại, bỏ qua seed.');
    return;
  }

  console.log('[SEED] Đang khởi tạo dữ liệu mẫu tiếng Việt cho ViệtBus Express...');

  // 1. Users (Admin, Staff, Customer)
  const adminHash = await bcrypt.hash('Admin@123', 10);
  const staffHash = await bcrypt.hash('Staff@123', 10);
  const custHash = await bcrypt.hash('Customer@123', 10);

  const usersRes = await query(
    `INSERT INTO users (full_name, email, phone, password_hash, role, is_verified, is_active) VALUES
      ('Lê Văn Long (Admin)', 'admin@vietbus.vn', '0901000001', $1, 'admin', TRUE, TRUE),
      ('Nguyễn Thành Công (Soát vé)', 'staff@vietbus.vn', '0901000002', $2, 'staff', TRUE, TRUE),
      ('Hồ Thị Thúy Ngân', 'khachhang@vietbus.vn', '0909123456', $3, 'customer', TRUE, TRUE),
      ('Võ Tấn Phát', 'phat.vo@vietbus.vn', '0912345678', $3, 'customer', TRUE, TRUE),
      ('Trần Nhật Khôi', 'khoi.tran@vietbus.vn', '0987654321', $3, 'customer', TRUE, TRUE)
     RETURNING id, email, role`,
    [adminHash, staffHash, custHash]
  );
  const adminId = usersRes.rows[0].id;
  const staffId = usersRes.rows[1].id;
  const cust1Id = usersRes.rows[2].id;
  const cust2Id = usersRes.rows[3].id;

  // 2. Stations
  const stationsRes = await query(
    `INSERT INTO stations (name, city, province, address, phone) VALUES
      ('Bến xe Miền Đông Mới', 'TP. Hồ Chí Minh', 'TP. Hồ Chí Minh', '501 Hoàng Hữu Nam, TP. Thủ Đức, TP.HCM', '1900 6067'),
      ('Bến xe Miền Tây', 'TP. Hồ Chí Minh', 'TP. Hồ Chí Minh', '395 Kinh Dương Vương, Q. Bình Tân, TP.HCM', '1900 6068'),
      ('Bến xe Liên tỉnh Đà Lạt', 'Đà Lạt', 'Lâm Đồng', '01 Tô Hiến Thành, Phường 3, TP. Đà Lạt', '0263 3822 123'),
      ('Bến xe Phía Nam Nha Trang', 'Nha Trang', 'Khánh Hòa', 'KM6 Đường 23/10, Vĩnh Trung, TP. Nha Trang', '0258 3812 456'),
      ('Bến xe Trung tâm Cần Thơ', 'Cần Thơ', 'Cần Thơ', 'QL1A, Hưng Thạnh, Cái Răng, TP. Cần Thơ', '0292 3830 789'),
      ('Bến xe Trung tâm Đà Nẵng', 'Đà Nẵng', 'Đà Nẵng', '185 Tôn Đức Thắng, Liên Chiểu, TP. Đà Nẵng', '0236 3767 679'),
      ('Bến xe Mỹ Đình', 'Hà Nội', 'Hà Nội', '20 Phạm Hùng, Nam Từ Liêm, TP. Hà Nội', '024 3768 5549'),
      ('Bến xe Vũng Tàu', 'Vũng Tàu', 'Bà Rịa - Vũng Tàu', '192 Nam Kỳ Khởi Nghĩa, TP. Vũng Tàu', '0254 3859 727')
     RETURNING id, name, city`
  );
  const st = {};
  for (const r of stationsRes.rows) st[r.name] = r.id;

  // 3. Stop Points
  const stopsRes = await query(
    `INSERT INTO stop_points (station_id, name, address, stop_type) VALUES
      ($1, 'Cổng chính Bến xe Miền Đông Mới', '501 Hoàng Hữu Nam, TP. Thủ Đức', 'both'),
      ($1, 'Văn phòng Hàng Xanh', '272 Đinh Bộ Lĩnh, Q. Bình Thạnh, TP.HCM', 'pickup'),
      ($1, 'Ngã tư Thủ Đức', 'Xa lộ Hà Nội, TP. Thủ Đức', 'both'),
      ($2, 'Cổng chính Bến xe Miền Tây', '395 Kinh Dương Vương, Bình Tân, TP.HCM', 'both'),
      ($2, 'Văn phòng Lê Hồng Phong', '202 Lê Hồng Phong, Quận 5, TP.HCM', 'pickup'),
      ($3, 'Bến xe Liên tỉnh Đà Lạt', '01 Tô Hiến Thành, TP. Đà Lạt', 'both'),
      ($3, 'Ngã 5 Đại học Đà Lạt', '01 Phù Đổng Thiên Vương, TP. Đà Lạt', 'dropoff'),
      ($4, 'Bến xe Phía Nam Nha Trang', 'Đường 23/10, TP. Nha Trang', 'both'),
      ($4, 'Văn phòng Trần Phú Nha Trang', '86 Trần Phú, TP. Nha Trang', 'dropoff'),
      ($5, 'Bến xe Trung tâm Cần Thơ', 'QL1A, Cái Răng, TP. Cần Thơ', 'both'),
      ($5, 'Văn phòng Ninh Kiều', '120 Đường 30/4, Ninh Kiều, Cần Thơ', 'dropoff'),
      ($6, 'Bến xe Trung tâm Đà Nẵng', '185 Tôn Đức Thắng, TP. Đà Nẵng', 'both'),
      ($7, 'Bến xe Mỹ Đình', '20 Phạm Hùng, Nam Từ Liêm, Hà Nội', 'both'),
      ($8, 'Bến xe Vũng Tàu', '192 Nam Kỳ Khởi Nghĩa, TP. Vũng Tàu', 'both'),
      ($8, 'Bãi Sau - Thùy Vân', '150 Thùy Vân, TP. Vũng Tàu', 'dropoff')
     RETURNING id, name`,
    [
      st['Bến xe Miền Đông Mới'],
      st['Bến xe Miền Tây'],
      st['Bến xe Liên tỉnh Đà Lạt'],
      st['Bến xe Phía Nam Nha Trang'],
      st['Bến xe Trung tâm Cần Thơ'],
      st['Bến xe Trung tâm Đà Nẵng'],
      st['Bến xe Mỹ Đình'],
      st['Bến xe Vũng Tàu'],
    ]
  );
  const sp = {};
  for (const r of stopsRes.rows) sp[r.name] = r.id;

  // 4. Routes
  const routesRes = await query(
    `INSERT INTO routes (code, name, origin_station_id, destination_station_id, distance_km, estimated_duration_min, base_price, description) VALUES
      ('HCM-DL', 'TP. Hồ Chí Minh → Đà Lạt', $1, $3, 308, 390, 290000, 'Tuyến cao tốc Dầu Giây - Liên Khương, xe chạy êm, có trạm dừng chân Bảo Lộc.'),
      ('DL-HCM', 'Đà Lạt → TP. Hồ Chí Minh', $3, $1, 308, 390, 290000, 'Chiều về TP.HCM từ Đà Lạt, hỗ trợ trung chuyển nội thành.'),
      ('HCM-NT', 'TP. Hồ Chí Minh → Nha Trang', $1, $4, 430, 480, 320000, 'Tuyến cao tốc Bắc - Nam qua Phan Thiết, rút ngắn thời gian di chuyển.'),
      ('HCM-CT', 'TP. Hồ Chí Minh → Cần Thơ', $2, $5, 169, 210, 175000, 'Cao tốc Trung Lương - Mỹ Thuận - Cần Thơ, nhiều khung giờ trong ngày.'),
      ('HCM-VT', 'TP. Hồ Chí Minh → Vũng Tàu', $1, $8, 105, 135, 160000, 'Xe ghế ngồi cao cấp và Limousine đưa đón tận nơi trung tâm biển Vũng Tàu.'),
      ('HN-DN', 'Hà Nội → Đà Nẵng', $7, $6, 765, 840, 450000, 'Tuyến Bắc Trung Bộ giường nằm cao cấp đầy đủ tiện nghi.')
     RETURNING id, code`,
    [
      st['Bến xe Miền Đông Mới'],
      st['Bến xe Miền Tây'],
      st['Bến xe Liên tỉnh Đà Lạt'],
      st['Bến xe Phía Nam Nha Trang'],
      st['Bến xe Trung tâm Cần Thơ'],
      st['Bến xe Trung tâm Đà Nẵng'],
      st['Bến xe Mỹ Đình'],
      st['Bến xe Vũng Tàu'],
    ]
  );
  const rt = {};
  for (const r of routesRes.rows) rt[r.code] = r.id;

  // 5. Route Stops
  const routeStopsData = [
    [rt['HCM-DL'], sp['Văn phòng Hàng Xanh'], 1, 0, 'pickup'],
    [rt['HCM-DL'], sp['Cổng chính Bến xe Miền Đông Mới'], 2, 25, 'pickup'],
    [rt['HCM-DL'], sp['Bến xe Liên tỉnh Đà Lạt'], 3, 375, 'dropoff'],
    [rt['HCM-DL'], sp['Ngã 5 Đại học Đà Lạt'], 4, 390, 'dropoff'],

    [rt['DL-HCM'], sp['Bến xe Liên tỉnh Đà Lạt'], 1, 0, 'pickup'],
    [rt['DL-HCM'], sp['Ngã tư Thủ Đức'], 2, 365, 'dropoff'],
    [rt['DL-HCM'], sp['Cổng chính Bến xe Miền Đông Mới'], 3, 390, 'dropoff'],

    [rt['HCM-NT'], sp['Văn phòng Hàng Xanh'], 1, 0, 'pickup'],
    [rt['HCM-NT'], sp['Cổng chính Bến xe Miền Đông Mới'], 2, 30, 'pickup'],
    [rt['HCM-NT'], sp['Bến xe Phía Nam Nha Trang'], 3, 460, 'dropoff'],
    [rt['HCM-NT'], sp['Văn phòng Trần Phú Nha Trang'], 4, 480, 'dropoff'],

    [rt['HCM-CT'], sp['Văn phòng Lê Hồng Phong'], 1, 0, 'pickup'],
    [rt['HCM-CT'], sp['Cổng chính Bến xe Miền Tây'], 2, 25, 'pickup'],
    [rt['HCM-CT'], sp['Bến xe Trung tâm Cần Thơ'], 3, 195, 'dropoff'],
    [rt['HCM-CT'], sp['Văn phòng Ninh Kiều'], 4, 210, 'dropoff'],

    [rt['HCM-VT'], sp['Văn phòng Hàng Xanh'], 1, 0, 'pickup'],
    [rt['HCM-VT'], sp['Cổng chính Bến xe Miền Đông Mới'], 2, 20, 'pickup'],
    [rt['HCM-VT'], sp['Bến xe Vũng Tàu'], 3, 120, 'dropoff'],
    [rt['HCM-VT'], sp['Bãi Sau - Thùy Vân'], 4, 135, 'dropoff'],

    [rt['HN-DN'], sp['Bến xe Mỹ Đình'], 1, 0, 'pickup'],
    [rt['HN-DN'], sp['Bến xe Trung tâm Đà Nẵng'], 2, 840, 'dropoff'],
  ];
  for (const rs of routeStopsData) {
    await query(
      'INSERT INTO route_stops (route_id, stop_point_id, stop_order, offset_minutes, stop_role) VALUES ($1,$2,$3,$4,$5)',
      rs
    );
  }

  // 6. Seat Layouts
  const layoutsRes = await query(
    `INSERT INTO seat_layouts (name, vehicle_type, decks, total_seats, layout_json, description) VALUES
      ('Giường nằm 36 chỗ (2 tầng)', 'sleeper', 2, 36, $1::jsonb, 'Xe giường nằm 2 tầng tiêu chuẩn, có rèm che riêng tư và cổng sạc USB.'),
      ('Limousine 22 phòng VIP', 'limousine', 2, 22, $2::jsonb, 'Xe cabin phòng nằm VIP cao cấp, màn hình giải trí, chăn gối êm ái.'),
      ('Ghế ngồi cao cấp 28 chỗ', 'seater', 1, 28, $3::jsonb, 'Xe ghế ngả êm ái phù hợp chặng ngắn 2-4 giờ.')
     RETURNING id, vehicle_type`,
    [
      JSON.stringify(buildSleeper36Layout()),
      JSON.stringify(buildLimousine22Layout()),
      JSON.stringify(buildSeater28Layout()),
    ]
  );
  const lay = {};
  for (const r of layoutsRes.rows) lay[r.vehicle_type] = r.id;

  // 7. Buses
  const busesRes = await query(
    `INSERT INTO buses (license_plate, name, operator_name, seat_layout_id, amenities, status) VALUES
      ('51B-24071', 'ViệtBus Sleeper 01', 'ViệtBus Express', $1, '["WiFi tốc độ cao","Điều hòa","Nước suối miễn phí","Cổng sạc USB","Chăn gối"]'::jsonb, 'active'),
      ('51B-24072', 'ViệtBus Limousine VIP 01', 'ViệtBus Express', $2, '["Cabin riêng tư","Màn hình LCD","WiFi 5G","Khăn lạnh & Nước suối","Cổng sạc Type-C"]'::jsonb, 'active'),
      ('51B-24073', 'ViệtBus Limousine VIP 02', 'ViệtBus Express', $2, '["Cabin riêng tư","Màn hình LCD","WiFi 5G","Cổng sạc Type-C"]'::jsonb, 'active'),
      ('51B-24074', 'ViệtBus Sleeper 02', 'ViệtBus Express', $1, '["WiFi tốc độ cao","Điều hòa","Nước suối miễn phí","Cổng sạc USB"]'::jsonb, 'active'),
      ('51B-24075', 'ViệtBus Express Ghế Ngồi 01', 'ViệtBus Express', $3, '["Điều hòa","Nước suối","WiFi","Ghế ngả 135 độ"]'::jsonb, 'active'),
      ('29B-88707', 'ViệtBus Bắc Nam 01', 'ViệtBus Express', $1, '["WiFi","Điều hòa","Chăn gối","Nhà vệ sinh trên xe"]'::jsonb, 'active')
     RETURNING id, license_plate`,
    [lay.sleeper, lay.limousine, lay.seater]
  );
  const bus = {};
  for (const r of busesRes.rows) bus[r.license_plate] = r.id;

  // Helper to create trip + copy route stops
  async function createSeedTrip({ code, routeCode, busPlate, offsetHoursFromNow, durationMin, price, status }) {
    const dep = new Date(Date.now() + offsetHoursFromNow * 3600 * 1000);
    dep.setMinutes(0, 0, 0);
    const arr = new Date(dep.getTime() + durationMin * 60 * 1000);
    const tRes = await query(
      `INSERT INTO trips (trip_code, route_id, bus_id, departure_time, arrival_time, price, status, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [code, rt[routeCode], busPlate ? bus[busPlate] : null, dep.toISOString(), arr.toISOString(), price, status, adminId]
    );
    const tripId = tRes.rows[0].id;
    const rStops = await query('SELECT * FROM route_stops WHERE route_id = $1 ORDER BY stop_order', [rt[routeCode]]);
    const stopIds = [];
    for (const s of rStops.rows) {
      const sTime = new Date(dep.getTime() + s.offset_minutes * 60 * 1000);
      const tsRes = await query(
        `INSERT INTO trip_stops (trip_id, stop_point_id, stop_order, scheduled_time, stop_role)
         VALUES ($1, $2, $3, $4, $5) RETURNING id, stop_role`,
        [tripId, s.stop_point_id, s.stop_order, sTime.toISOString(), s.stop_role]
      );
      stopIds.push(tsRes.rows[0]);
    }
    return { tripId, stopIds };
  }

  // 8. Trips: Past completed trips (for reports) + Upcoming active trips (for demo booking) + 1 draft trip
  const pastTrip1 = await createSeedTrip({ code: 'VB-PAST-01', routeCode: 'HCM-DL', busPlate: '51B-24072', offsetHoursFromNow: -72, durationMin: 390, price: 390000, status: 'completed' });
  const pastTrip2 = await createSeedTrip({ code: 'VB-PAST-02', routeCode: 'HCM-NT', busPlate: '51B-24071', offsetHoursFromNow: -48, durationMin: 480, price: 320000, status: 'completed' });
  const pastTrip3 = await createSeedTrip({ code: 'VB-PAST-03', routeCode: 'HCM-CT', busPlate: '51B-24075', offsetHoursFromNow: -24, durationMin: 210, price: 175000, status: 'completed' });

  const activeTripsSpec = [
    // Ngày mai & 3 ngày tới (đảm bảo luôn > 24h để demo hủy vé lẫn soát vé)
    { code: 'VB-DL-101', routeCode: 'HCM-DL', busPlate: '51B-24071', offsetHoursFromNow: 6, durationMin: 390, price: 290000, status: 'active' },
    { code: 'VB-DL-102', routeCode: 'HCM-DL', busPlate: '51B-24072', offsetHoursFromNow: 28, durationMin: 390, price: 390000, status: 'active' },
    { code: 'VB-DL-103', routeCode: 'HCM-DL', busPlate: '51B-24073', offsetHoursFromNow: 34, durationMin: 390, price: 410000, status: 'active' },
    { code: 'VB-DL-104', routeCode: 'HCM-DL', busPlate: '51B-24071', offsetHoursFromNow: 52, durationMin: 390, price: 290000, status: 'active' },
    { code: 'VB-DL-105', routeCode: 'DL-HCM', busPlate: '51B-24072', offsetHoursFromNow: 30, durationMin: 390, price: 390000, status: 'active' },
    { code: 'VB-NT-201', routeCode: 'HCM-NT', busPlate: '51B-24074', offsetHoursFromNow: 26, durationMin: 480, price: 320000, status: 'active' },
    { code: 'VB-NT-202', routeCode: 'HCM-NT', busPlate: '51B-24073', offsetHoursFromNow: 36, durationMin: 480, price: 450000, status: 'active' },
    { code: 'VB-NT-203', routeCode: 'HCM-NT', busPlate: '51B-24074', offsetHoursFromNow: 54, durationMin: 480, price: 320000, status: 'active' },
    { code: 'VB-CT-301', routeCode: 'HCM-CT', busPlate: '51B-24075', offsetHoursFromNow: 8, durationMin: 210, price: 175000, status: 'active' },
    { code: 'VB-CT-302', routeCode: 'HCM-CT', busPlate: '51B-24075', offsetHoursFromNow: 27, durationMin: 210, price: 175000, status: 'active' },
    { code: 'VB-CT-303', routeCode: 'HCM-CT', busPlate: '51B-24071', offsetHoursFromNow: 50, durationMin: 210, price: 210000, status: 'active' },
    { code: 'VB-VT-401', routeCode: 'HCM-VT', busPlate: '51B-24075', offsetHoursFromNow: 10, durationMin: 135, price: 160000, status: 'active' },
    { code: 'VB-VT-402', routeCode: 'HCM-VT', busPlate: '51B-24072', offsetHoursFromNow: 29, durationMin: 135, price: 220000, status: 'active' },
    { code: 'VB-DN-501', routeCode: 'HN-DN', busPlate: '29B-88707', offsetHoursFromNow: 32, durationMin: 840, price: 450000, status: 'active' },
    { code: 'VB-DRAFT-99', routeCode: 'HCM-DL', busPlate: '51B-24071', offsetHoursFromNow: 76, durationMin: 390, price: 290000, status: 'draft' },
  ];

  const createdTrips = {};
  for (const spec of activeTripsSpec) {
    createdTrips[spec.code] = await createSeedTrip(spec);
  }

  // 9. Sample Bookings & Payments (cho demo tra cứu, lịch sử, soát vé & báo cáo doanh thu)
  async function createSamplePaidBooking({ bookingCode, tripObj, userId, name, email, phone, seats, unitPrice, checkedIn = false }) {
    const pickup = tripObj.stopIds.find((s) => s.stop_role === 'pickup' || s.stop_role === 'both')?.id || null;
    const dropoff = [...tripObj.stopIds].reverse().find((s) => s.stop_role === 'dropoff' || s.stop_role === 'both')?.id || null;
    const total = seats.length * unitPrice;
    const bRes = await query(
      `INSERT INTO bookings (booking_code, trip_id, user_id, contact_name, contact_email, contact_phone,
         pickup_stop_id, dropoff_stop_id, subtotal_amount, discount_amount, total_amount, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,0,$9,'paid') RETURNING id`,
      [bookingCode, tripObj.tripId, userId, name, email, phone, pickup, dropoff, total]
    );
    const bookingId = bRes.rows[0].id;
    for (const seat of seats) {
      await query(
        `INSERT INTO booking_tickets (booking_id, trip_id, ticket_code, seat_code, passenger_name, passenger_phone, price, status, checked_in_at, checked_in_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          bookingId,
          tripObj.tripId,
          `TK-${bookingCode}-${seat}`,
          seat,
          name,
          phone,
          unitPrice,
          checkedIn ? 'checked_in' : 'paid',
          checkedIn ? new Date().toISOString() : null,
          checkedIn ? staffId : null,
        ]
      );
    }
    await query(
      `INSERT INTO payments (booking_id, transaction_ref, method, amount, status, paid_at)
       VALUES ($1,$2,'vnpay_sim',$3,'success',NOW())`,
      [bookingId, `TXN-${bookingCode}`, total]
    );
  }

  // Bookings cho chuyến quá khứ (tạo biểu đồ doanh thu đẹp)
  await createSamplePaidBooking({
    bookingCode: 'VBDEMO01',
    tripObj: pastTrip1,
    userId: cust1Id,
    name: 'Hồ Thị Thúy Ngân',
    email: 'khachhang@vietbus.vn',
    phone: '0909123456',
    seats: ['A01', 'A02', 'A03'],
    unitPrice: 390000,
    checkedIn: true,
  });
  await createSamplePaidBooking({
    bookingCode: 'VBDEMO02',
    tripObj: pastTrip2,
    userId: cust2Id,
    name: 'Võ Tấn Phát',
    email: 'phat.vo@vietbus.vn',
    phone: '0912345678',
    seats: ['A01', 'A02', 'B01', 'B02'],
    unitPrice: 320000,
    checkedIn: true,
  });
  await createSamplePaidBooking({
    bookingCode: 'VBDEMO03',
    tripObj: pastTrip3,
    userId: null,
    name: 'Nguyễn Minh Quân (Khách vãng lai)',
    email: 'quan.guest@example.com',
    phone: '0933112233',
    seats: ['G01', 'G02', 'G03', 'G04', 'G05'],
    unitPrice: 175000,
    checkedIn: true,
  });

  // Bookings cho chuyến sắp chạy (demo soát vé, tra cứu, hủy vé, ghế đã bán trên sơ đồ)
  await createSamplePaidBooking({
    bookingCode: 'VB202607',
    tripObj: createdTrips['VB-DL-102'],
    userId: cust1Id,
    name: 'Hồ Thị Thúy Ngân',
    email: 'khachhang@vietbus.vn',
    phone: '0909123456',
    seats: ['A01', 'A02'],
    unitPrice: 390000,
    checkedIn: false,
  });
  await createSamplePaidBooking({
    bookingCode: 'VBGST777',
    tripObj: createdTrips['VB-DL-101'],
    userId: null,
    name: 'Phạm Hoàng Nam',
    email: 'nam.guest@example.com',
    phone: '0977888999',
    seats: ['A01', 'A04'],
    unitPrice: 290000,
    checkedIn: false,
  });
  await createSamplePaidBooking({
    bookingCode: 'VBNT2026',
    tripObj: createdTrips['VB-NT-201'],
    userId: cust2Id,
    name: 'Võ Tấn Phát',
    email: 'phat.vo@vietbus.vn',
    phone: '0912345678',
    seats: ['A05', 'A06'],
    unitPrice: 320000,
    checkedIn: false,
  });

  // 10. Promotions
  await query(
    `INSERT INTO promotions (code, title, description, discount_type, discount_value, max_discount, min_order_amount, valid_from, valid_to, usage_limit) VALUES
      ('VIETBUS10', 'Giảm 10% đặt vé sớm', 'Áp dụng cho đơn đặt vé từ 250.000đ trở lên, giảm tối đa 60.000đ.', 'percent', 10, 60000, 250000, NOW() - INTERVAL '7 days', NOW() + INTERVAL '60 days', 200),
      ('CHAOHE50', 'Giảm ngay 50.000đ tuyến du lịch', 'Ưu đãi trực tiếp 50.000đ cho đơn từ 350.000đ tuyến Đà Lạt & Nha Trang.', 'fixed', 50000, 50000, 350000, NOW() - INTERVAL '7 days', NOW() + INTERVAL '60 days', 150),
      ('NHOM7UMT', 'Ưu đãi sinh viên UMT - Giảm 15%', 'Mã ưu đãi đặc biệt dành cho sinh viên đặt vé liên tỉnh.', 'percent', 15, 80000, 150000, NOW() - INTERVAL '7 days', NOW() + INTERVAL '90 days', 500)`
  );

  // 11. Articles
  await query(
    `INSERT INTO articles (title, slug, summary, content, category, image_url, author_id) VALUES
      ('Khai trương tuyến Limousine 22 phòng VIP TP.HCM – Đà Lạt', 'khai-truong-limousine-hcm-da-lat',
       'Trải nghiệm hành trình êm ái với cabin riêng tư, màn hình LCD, WiFi 5G và nước uống miễn phí.',
       'ViệtBus Express chính thức đưa vào vận hành đội xe Limousine 22 phòng thế hệ mới trên tuyến TP.HCM – Đà Lạt.\n\nMỗi phòng được trang bị rèm che riêng tư, cổng sạc Type-C, đèn đọc sách và ghế massage nhẹ. Thời gian di chuyển qua cao tốc chỉ khoảng 6 giờ 30 phút.\n\nQuý khách có thể đặt vé trực tuyến ngay trên hệ thống, chọn đúng vị trí phòng yêu thích và nhận vé điện tử QR qua email trong vài giây.',
       'news', 'https://images.unsplash.com/photo-1544620347-c4fd4a3d5957?w=800', $1),
      ('Hướng dẫn đặt vé không cần tài khoản và tra cứu vé điện tử', 'huong-dan-dat-ve-khong-can-tai-khoan',
       'Chỉ cần 4 bước đơn giản để chọn ghế, thanh toán và nhận mã QR lên xe mà không cần đăng ký.',
       'Với tính năng Guest Checkout của ViệtBus Express, hành khách có thể đặt vé nhanh chóng:\n1. Tìm chuyến xe theo điểm đi, điểm đến và ngày khởi hành.\n2. Chọn ghế trống trên sơ đồ ghế thời gian thực (hệ thống giữ ghế 10 phút).\n3. Chọn điểm đón/trả và nhập họ tên, SĐT, email nhận vé.\n4. Thanh toán trực tuyến và nhận vé điện tử QR.\n\nSau khi đặt thành công, chỉ cần vào mục Tra cứu vé và nhập Mã đặt chỗ + SĐT/Email để xem lại hoặc hủy vé theo chính sách.',
       'guide', 'https://images.unsplash.com/photo-1570125909232-eb263c188f7e?w=800', $1),
      ('Ưu đãi sinh viên giảm 15% với mã NHOM7UMT', 'uu-dai-sinh-vien-nhom7umt',
       'Nhập mã NHOM7UMT tại bước thanh toán để nhận ưu đãi lên đến 80.000đ cho mọi tuyến liên tỉnh.',
       'Đồng hành cùng sinh viên trong mùa lễ và kỳ nghỉ cuối tuần, ViệtBus Express triển khai chương trình giảm 15% giá vé cho tất cả các tuyến khi áp dụng mã NHOM7UMT.\n\nChương trình áp dụng cho đơn từ 150.000đ, giảm tối đa 80.000đ và có hiệu lực trên cả tài khoản thành viên lẫn khách vãng lai.',
       'promotion', 'https://images.unsplash.com/photo-1509749837427-ac94a2553d0e?w=800', $1)`,
    [adminId]
  );

  // 12. FAQs
  await query(
    `INSERT INTO faqs (question, answer, category, sort_order) VALUES
      ('Tôi có thể đặt vé mà không cần đăng ký tài khoản không?', 'Có. ViệtBus Express hỗ trợ đặt vé nhanh cho khách vãng lai (Guest Checkout). Bạn chỉ cần nhập họ tên, số điện thoại và email để nhận vé điện tử và mã đặt chỗ.', 'Đặt vé', 1),
      ('Ghế được giữ trong bao lâu khi tôi đang nhập thông tin thanh toán?', 'Sau khi chọn ghế và tạo đơn đặt chỗ, hệ thống sẽ giữ ghế cho bạn trong vòng 10 phút. Nếu quá 10 phút chưa thanh toán, ghế sẽ tự động được mở lại cho hành khách khác.', 'Đặt vé', 2),
      ('Chính sách hủy vé và hoàn tiền như thế nào?', 'Hành khách được hủy vé trực tuyến trước giờ xe khởi hành tối thiểu 24 giờ và được hoàn 100% giá vé (hoặc khi nhà xe hủy chuyến sẽ tự động hoàn 100%). Vé dưới 24 giờ trước giờ chạy không hỗ trợ hủy online.', 'Hủy vé & Hoàn tiền', 3),
      ('Tôi cần mang gì khi lên xe?', 'Bạn chỉ cần xuất trình Vé điện tử (có mã QR hoặc mã vé) trên điện thoại cho nhân viên soát vé tại bến trước giờ xuất bến 15-30 phút.', 'Lên xe & Hành lý', 4),
      ('Quy định hành lý miễn cước là bao nhiêu?', 'Mỗi hành khách được mang tối đa 20kg hành lý ký gửi và 7kg hành lý xách tay gọn nhẹ. Không mang hàng cấm, chất dễ cháy nổ lên xe.', 'Lên xe & Hành lý', 5)`
  );

  // 13. Policies
  await query(
    `INSERT INTO policies (slug, title, content, sort_order) VALUES
      ('chinh-sach-huy-ve', 'Chính sách hủy vé và hoàn tiền',
       '1. Hủy vé trước giờ khởi hành từ 24 giờ trở lên: Hỗ trợ hủy trực tuyến miễn phí và hoàn 100% giá trị vé.\n2. Hủy vé dưới 24 giờ trước giờ khởi hành: Không hỗ trợ hủy online để đảm bảo kế hoạch vận hành chuyến xe.\n3. Trường hợp nhà xe hủy chuyến đột xuất: Toàn bộ đặt chỗ đã thanh toán được tự động chuyển trạng thái hủy và hoàn tiền 100%.\n4. Đơn đặt chỗ đang chờ thanh toán (pending) chưa hoàn tất có thể hủy ngay lập tức bất kỳ lúc nào.', 1),
      ('quy-dinh-van-chuyen', 'Quy định vận chuyển hành khách & hành lý',
       '1. Hành khách có mặt tại điểm đón trước giờ xe chạy tối thiểu 20 phút để nhân viên soát vé (check-in).\n2. Trẻ em dưới 6 tuổi (cao dưới 1.2m) đi cùng người lớn và ngồi chung ghế được miễn vé.\n3. Mỗi hành khách được miễn phí 20kg hành lý ký gửi.\n4. Giữ vệ sinh chung, không hút thuốc trên xe và tuân thủ hướng dẫn của tài xế, phụ xe.', 2),
      ('chinh-sach-bao-mat', 'Chính sách bảo mật thông tin khách hàng',
       '1. ViệtBus Express chỉ thu thập họ tên, số điện thoại và email nhằm mục đích xuất vé điện tử, liên hệ điểm đón và hỗ trợ tra cứu/hủy vé.\n2. Mật khẩu tài khoản được mã hóa một chiều bằng thuật toán bcrypt.\n3. Hệ thống áp dụng bảo vệ phiên đăng nhập, chống tấn công CSRF và giới hạn tần suất truy cập bất thường.', 3)`
  );

  console.log('[SEED] Khởi tạo dữ liệu mẫu hoàn tất!');
}

if (require.main === module) {
  seedDb()
    .then(() => closePool())
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[SEED] Lỗi seed dữ liệu:', err);
      process.exit(1);
    });
}

module.exports = { seedDb };
