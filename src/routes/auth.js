const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const express = require('express');
const rateLimit = require('express-rate-limit');
const { query } = require('../db/pool');
const { requireAuth, requireRole } = require('../middleware/auth');
const { sendVerificationEmail, sendPasswordResetEmail } = require('../services/emailService');

const authRouter = express.Router();
const accountRouter = express.Router();
const adminUsersRouter = express.Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 50,
  standardHeaders: true,
  legacyHeaders: false,
  message: 'Bạn gửi quá nhiều yêu cầu xác thực. Vui lòng thử lại sau ít phút.',
});

// ==================== AUTH ROUTES (Module 1 - Thành viên 1) ====================
authRouter.get('/register', (req, res) => {
  if (req.session.user) return res.redirect('/account/profile');
  res.render('auth/register', { title: 'Đăng ký tài khoản' });
});

authRouter.post('/register', authLimiter, async (req, res, next) => {
  try {
    const fullName = String(req.body.full_name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const phone = String(req.body.phone || '').trim();
    const password = String(req.body.password || '');
    const confirmPassword = String(req.body.confirm_password || '');

    if (!fullName || !email || !password) {
      req.flash('error', 'Vui lòng nhập đầy đủ họ tên, email và mật khẩu.');
      return res.redirect('/auth/register');
    }
    if (password.length < 6) {
      req.flash('error', 'Mật khẩu phải có ít nhất 6 ký tự.');
      return res.redirect('/auth/register');
    }
    if (password !== confirmPassword) {
      req.flash('error', 'Xác nhận mật khẩu không khớp.');
      return res.redirect('/auth/register');
    }

    const exists = await query('SELECT id FROM users WHERE email = $1', [email]);
    if (exists.rows.length > 0) {
      req.flash('error', 'Email này đã được đăng ký. Vui lòng đăng nhập hoặc dùng email khác.');
      return res.redirect('/auth/register');
    }

    const hash = await bcrypt.hash(password, 10);
    const userRes = await query(
      `INSERT INTO users (full_name, email, phone, password_hash, role, is_verified, is_active)
       VALUES ($1, $2, $3, $4, 'customer', FALSE, TRUE)
       RETURNING id, full_name, email, phone, role, is_verified`,
      [fullName, email, phone, hash]
    );
    const user = userRes.rows[0];

    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 24 * 3600 * 1000);
    await query(
      'INSERT INTO email_verifications (user_id, token, expires_at) VALUES ($1, $2, $3)',
      [user.id, token, expiresAt.toISOString()]
    );

    await sendVerificationEmail(user, token);

    req.flash(
      'success',
      `Đăng ký thành công! Vui lòng kiểm tra email (${email}) hoặc mở Hộp thư demo (/dev/emails) để xác thực tài khoản trước khi đăng nhập.`
    );
    return res.redirect('/auth/login');
  } catch (err) {
    return next(err);
  }
});

authRouter.get('/verify-email/:token', async (req, res, next) => {
  try {
    const token = req.params.token;
    const vRes = await query(
      `SELECT ev.*, u.email, u.full_name FROM email_verifications ev
       JOIN users u ON u.id = ev.user_id
       WHERE ev.token = $1`,
      [token]
    );
    if (!vRes.rows.length) {
      req.flash('error', 'Liên kết xác thực không hợp lệ.');
      return res.redirect('/auth/login');
    }
    const rec = vRes.rows[0];
    if (rec.used_at) {
      req.flash('info', 'Email của bạn đã được xác thực trước đó. Bạn có thể đăng nhập ngay.');
      return res.redirect('/auth/login');
    }
    if (new Date(rec.expires_at) < new Date()) {
      req.flash('error', 'Liên kết xác thực đã hết hạn. Vui lòng yêu cầu gửi lại email xác thực.');
      return res.redirect('/auth/login');
    }

    await query('UPDATE users SET is_verified = TRUE, updated_at = NOW() WHERE id = $1', [rec.user_id]);
    await query('UPDATE email_verifications SET used_at = NOW() WHERE id = $1', [rec.id]);

    req.flash('success', `Xác thực email ${rec.email} thành công! Bạn đã có thể đăng nhập.`);
    return res.redirect('/auth/login');
  } catch (err) {
    return next(err);
  }
});

authRouter.post('/resend-verification', authLimiter, async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const uRes = await query('SELECT * FROM users WHERE email = $1', [email]);
    if (uRes.rows.length && !uRes.rows[0].is_verified) {
      const user = uRes.rows[0];
      const token = crypto.randomBytes(32).toString('hex');
      const expiresAt = new Date(Date.now() + 24 * 3600 * 1000);
      await query(
        'INSERT INTO email_verifications (user_id, token, expires_at) VALUES ($1, $2, $3)',
        [user.id, token, expiresAt.toISOString()]
      );
      await sendVerificationEmail(user, token);
    }
    req.flash('info', 'Nếu email tồn tại và chưa xác thực, hệ thống đã gửi lại liên kết xác thực.');
    return res.redirect('/auth/login');
  } catch (err) {
    return next(err);
  }
});

authRouter.get('/login', (req, res) => {
  if (req.session.user) return res.redirect('/');
  res.render('auth/login', { title: 'Đăng nhập' });
});

authRouter.post('/login', authLimiter, async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    const uRes = await query('SELECT * FROM users WHERE email = $1', [email]);
    if (!uRes.rows.length) {
      req.flash('error', 'Email hoặc mật khẩu không chính xác.');
      return res.redirect('/auth/login');
    }

    const user = uRes.rows[0];
    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) {
      req.flash('error', 'Email hoặc mật khẩu không chính xác.');
      return res.redirect('/auth/login');
    }
    if (!user.is_active) {
      req.flash('error', 'Tài khoản của bạn đã bị khóa. Vui lòng liên hệ quản trị viên.');
      return res.redirect('/auth/login');
    }
    if (!user.is_verified) {
      req.flash('warning', 'Tài khoản chưa xác thực email. Vui lòng kiểm tra email (hoặc /dev/emails) để xác thực.');
      return res.redirect('/auth/login');
    }

    req.session.user = {
      id: user.id,
      full_name: user.full_name,
      email: user.email,
      phone: user.phone,
      role: user.role,
      is_verified: user.is_verified,
    };

    const returnTo = req.session.returnTo;
    delete req.session.returnTo;

    req.flash('success', `Chào mừng ${user.full_name} quay trở lại!`);
    if (returnTo) return res.redirect(returnTo);
    if (user.role === 'admin') return res.redirect('/admin/dashboard');
    if (user.role === 'staff') return res.redirect('/staff/checkin');
    return res.redirect('/');
  } catch (err) {
    return next(err);
  }
});

authRouter.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.redirect('/');
  });
});

authRouter.get('/forgot-password', (req, res) => {
  res.render('auth/forgot-password', { title: 'Quên mật khẩu' });
});

authRouter.post('/forgot-password', authLimiter, async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const uRes = await query('SELECT * FROM users WHERE email = $1', [email]);
    if (uRes.rows.length) {
      const user = uRes.rows[0];
      const token = crypto.randomBytes(32).toString('hex');
      const expiresAt = new Date(Date.now() + 3600 * 1000);
      await query(
        'INSERT INTO password_resets (user_id, token, expires_at) VALUES ($1, $2, $3)',
        [user.id, token, expiresAt.toISOString()]
      );
      await sendPasswordResetEmail(user, token);
    }
    req.flash('info', 'Nếu email tồn tại trong hệ thống, liên kết đặt lại mật khẩu đã được gửi (xem tại /dev/emails khi demo).');
    return res.redirect('/auth/forgot-password');
  } catch (err) {
    return next(err);
  }
});

authRouter.get('/reset-password/:token', async (req, res, next) => {
  try {
    const rRes = await query(
      'SELECT * FROM password_resets WHERE token = $1 AND used_at IS NULL AND expires_at > NOW()',
      [req.params.token]
    );
    if (!rRes.rows.length) {
      req.flash('error', 'Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.');
      return res.redirect('/auth/forgot-password');
    }
    res.render('auth/reset-password', { title: 'Đặt lại mật khẩu', token: req.params.token });
  } catch (err) {
    return next(err);
  }
});

authRouter.post('/reset-password/:token', authLimiter, async (req, res, next) => {
  try {
    const password = String(req.body.password || '');
    const confirmPassword = String(req.body.confirm_password || '');
    if (password.length < 6 || password !== confirmPassword) {
      req.flash('error', 'Mật khẩu phải từ 6 ký tự và khớp với mật khẩu xác nhận.');
      return res.redirect(`/auth/reset-password/${req.params.token}`);
    }
    const rRes = await query(
      'SELECT * FROM password_resets WHERE token = $1 AND used_at IS NULL AND expires_at > NOW()',
      [req.params.token]
    );
    if (!rRes.rows.length) {
      req.flash('error', 'Liên kết đặt lại mật khẩu đã hết hạn.');
      return res.redirect('/auth/forgot-password');
    }
    const rec = rRes.rows[0];
    const hash = await bcrypt.hash(password, 10);
    await query('UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2', [hash, rec.user_id]);
    await query('UPDATE password_resets SET used_at = NOW() WHERE id = $1', [rec.id]);
    req.flash('success', 'Đặt lại mật khẩu thành công! Vui lòng đăng nhập bằng mật khẩu mới.');
    return res.redirect('/auth/login');
  } catch (err) {
    return next(err);
  }
});

// ==================== ACCOUNT ROUTES (Hồ sơ & Lịch sử đặt vé) ====================
accountRouter.use(requireAuth);

accountRouter.get('/profile', async (req, res, next) => {
  try {
    const uRes = await query('SELECT id, full_name, email, phone, role, is_verified, created_at FROM users WHERE id = $1', [
      req.session.user.id,
    ]);
    res.render('account/profile', { title: 'Hồ sơ cá nhân', user: uRes.rows[0] });
  } catch (err) {
    return next(err);
  }
});

accountRouter.post('/profile', async (req, res, next) => {
  try {
    const fullName = String(req.body.full_name || '').trim();
    const phone = String(req.body.phone || '').trim();
    if (!fullName) {
      req.flash('error', 'Họ tên không được để trống.');
      return res.redirect('/account/profile');
    }
    await query('UPDATE users SET full_name = $1, phone = $2, updated_at = NOW() WHERE id = $3', [
      fullName,
      phone,
      req.session.user.id,
    ]);
    req.session.user.full_name = fullName;
    req.session.user.phone = phone;
    req.flash('success', 'Đã cập nhật thông tin hồ sơ.');
    return res.redirect('/account/profile');
  } catch (err) {
    return next(err);
  }
});

accountRouter.post('/change-password', async (req, res, next) => {
  try {
    const currentPassword = String(req.body.current_password || '');
    const newPassword = String(req.body.new_password || '');
    const confirmPassword = String(req.body.confirm_password || '');

    if (newPassword.length < 6 || newPassword !== confirmPassword) {
      req.flash('error', 'Mật khẩu mới phải từ 6 ký tự và trùng khớp xác nhận.');
      return res.redirect('/account/profile');
    }
    const uRes = await query('SELECT password_hash FROM users WHERE id = $1', [req.session.user.id]);
    const ok = await bcrypt.compare(currentPassword, uRes.rows[0].password_hash);
    if (!ok) {
      req.flash('error', 'Mật khẩu hiện tại không đúng.');
      return res.redirect('/account/profile');
    }
    const hash = await bcrypt.hash(newPassword, 10);
    await query('UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2', [hash, req.session.user.id]);
    req.flash('success', 'Đổi mật khẩu thành công!');
    return res.redirect('/account/profile');
  } catch (err) {
    return next(err);
  }
});

accountRouter.get('/bookings', async (req, res, next) => {
  try {
    const { expireStaleHolds } = require('../services/bookingService');
    await expireStaleHolds();

    const bRes = await query(
      `SELECT b.*, t.trip_code, t.departure_time, t.arrival_time, t.status AS trip_status,
              r.name AS route_name,
              COALESCE(
                (SELECT string_agg(bt.seat_code, ', ' ORDER BY bt.seat_code)
                 FROM booking_tickets bt WHERE bt.booking_id = b.id), ''
              ) AS seats,
              (SELECT COUNT(*)::int FROM booking_tickets bt WHERE bt.booking_id = b.id) AS ticket_count
       FROM bookings b
       JOIN trips t ON t.id = b.trip_id
       JOIN routes r ON r.id = t.route_id
       WHERE b.user_id = $1
       ORDER BY b.created_at DESC`,
      [req.session.user.id]
    );
    res.render('account/bookings', {
      title: 'Lịch sử đặt vé',
      bookings: bRes.rows,
      cancelHoursBefore: Number(process.env.CANCEL_HOURS_BEFORE || 24),
    });
  } catch (err) {
    return next(err);
  }
});

// ==================== ADMIN USERS ROUTES (Quản lý người dùng) ====================
adminUsersRouter.use(requireRole('admin'));

adminUsersRouter.get('/', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    const role = String(req.query.role || '').trim();
    const params = [];
    const where = [];

    if (q) {
      params.push(`%${q}%`);
      where.push(`(full_name ILIKE $${params.length} OR email ILIKE $${params.length} OR phone ILIKE $${params.length})`);
    }
    if (role && ['customer', 'staff', 'admin'].includes(role)) {
      params.push(role);
      where.push(`role = $${params.length}`);
    }

    const sql = `SELECT id, full_name, email, phone, role, is_verified, is_active, created_at
                 FROM users
                 ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
                 ORDER BY created_at DESC`;
    const uRes = await query(sql, params);
    res.render('admin/users', {
      title: 'Quản lý người dùng',
      layout: 'admin',
      users: uRes.rows,
      filters: { q, role },
    });
  } catch (err) {
    return next(err);
  }
});

adminUsersRouter.post('/create', async (req, res, next) => {
  try {
    const fullName = String(req.body.full_name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const phone = String(req.body.phone || '').trim();
    const password = String(req.body.password || 'Staff@123');
    const role = ['customer', 'staff', 'admin'].includes(req.body.role) ? req.body.role : 'staff';

    if (!fullName || !email || password.length < 6) {
      req.flash('error', 'Vui lòng nhập đầy đủ họ tên, email và mật khẩu (>= 6 ký tự).');
      return res.redirect('/admin/users');
    }
    const exists = await query('SELECT id FROM users WHERE email = $1', [email]);
    if (exists.rows.length) {
      req.flash('error', 'Email đã tồn tại trong hệ thống.');
      return res.redirect('/admin/users');
    }
    const hash = await bcrypt.hash(password, 10);
    await query(
      `INSERT INTO users (full_name, email, phone, password_hash, role, is_verified, is_active)
       VALUES ($1, $2, $3, $4, $5, TRUE, TRUE)`,
      [fullName, email, phone, hash, role]
    );
    req.flash('success', `Đã tạo tài khoản ${email} (${role}).`);
    return res.redirect('/admin/users');
  } catch (err) {
    return next(err);
  }
});

adminUsersRouter.post('/:id/update', async (req, res, next) => {
  try {
    const targetId = Number(req.params.id);
    const role = ['customer', 'staff', 'admin'].includes(req.body.role) ? req.body.role : null;
    const isActive = req.body.is_active === 'true';
    const isVerified = req.body.is_verified === 'true';

    if (targetId === req.session.user.id && (!isActive || role !== 'admin')) {
      req.flash('error', 'Không thể tự khóa hoặc hạ quyền tài khoản admin đang đăng nhập.');
      return res.redirect('/admin/users');
    }
    await query(
      'UPDATE users SET role = COALESCE($1, role), is_active = $2, is_verified = $3, updated_at = NOW() WHERE id = $4',
      [role, isActive, isVerified, targetId]
    );
    req.flash('success', 'Đã cập nhật thông tin người dùng.');
    return res.redirect('/admin/users');
  } catch (err) {
    return next(err);
  }
});

module.exports = {
  authRouter,
  accountRouter,
  adminUsersRouter,
};
