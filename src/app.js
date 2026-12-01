require('dotenv').config();
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const session = require('express-session');
const cookieParser = require('cookie-parser');
const ejs = require('ejs');

const { PgSessionStore } = require('./db/sessionStore');
const { attachLocals, verifyCsrf } = require('./middleware/auth');
const { authRouter, accountRouter, adminUsersRouter } = require('./routes/auth');
const { adminCatalogRouter } = require('./routes/catalog');
const { staticRouter } = require('./routes/staticPages');
const { publicTripsRouter, adminTripsRouter } = require('./routes/trips');
const { bookingRouter } = require('./routes/booking');
const { operationsRouter } = require('./routes/operations');

function createApp() {
  const app = express();

  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, 'views'));
  app.set('trust proxy', 1);

  // Bảo mật HTTP Headers (cho phép Bootstrap/Tailwind/Chart.js CDN)
  app.use(
    helmet({
      contentSecurityPolicy: false,
    })
  );

  app.use(express.urlencoded({ extended: true }));
  app.use(express.json());
  app.use(cookieParser());
  app.use(express.static(path.join(__dirname, 'public')));

  // Session lưu trong PostgreSQL
  app.use(
    session({
      store: new PgSessionStore(),
      secret: process.env.SESSION_SECRET || 'vietbus-nhom7-secret-2026',
      resave: false,
      saveUninitialized: true,
      cookie: {
        httpOnly: true,
        sameSite: 'lax',
        maxAge: 24 * 60 * 60 * 1000,
      },
    })
  );

  app.use(attachLocals);

  // Helper render layout EJS gọn nhẹ (main = Bootstrap 5, admin = Bootstrap 5 Admin, static = Tailwind CSS)
  app.use((req, res, next) => {
    const origRender = res.render.bind(res);
    res.render = (view, options = {}, callback) => {
      const opts = { ...res.locals, ...options };
      const layoutName = opts.layout === false ? null : opts.layout || 'main';
      if (!layoutName) {
        return origRender(view, opts, callback);
      }
      const viewPath = path.join(app.get('views'), `${view}.ejs`);
      ejs.renderFile(viewPath, opts, (err, bodyHtml) => {
        if (err) return next(err);
        return origRender(`layouts/${layoutName}`, { ...opts, body: bodyHtml }, callback);
      });
    };
    next();
  });

  // Bảo vệ CSRF cho toàn bộ request POST/PUT/DELETE (trừ chatbot JSON public nếu cần — vẫn hỗ trợ X-CSRF-Token)
  app.use(verifyCsrf);

  // Healthcheck
  app.get('/health', (req, res) => res.json({ ok: true, app: 'ViệtBus Express - Nhóm 7' }));

  // ==================== ĐĂNG KÝ ROUTES 5 PHÂN HỆ ====================
  // Module 1: Tài khoản, xác thực & bảo mật
  app.use('/auth', authRouter);
  app.use('/account', accountRouter);
  app.use('/admin/users', adminUsersRouter);

  // Module 2: Danh mục vận hành, nội dung & trang tĩnh Tailwind
  app.use('/admin', adminCatalogRouter);
  app.use('/', staticRouter);

  // Module 3: Lịch chạy & tìm kiếm chuyến
  app.use('/', publicTripsRouter);
  app.use('/admin/trips', adminTripsRouter);

  // Module 4: Đặt vé, chọn ghế & thanh toán
  app.use('/', bookingRouter);

  // Module 5: Vé điện tử, soát vé, báo cáo & trợ lý ảo
  app.use('/', operationsRouter);

  // 404
  app.use((req, res) => {
    res.status(404).render('errors/404', { title: 'Không tìm thấy trang (404)' });
  });

  // Global error handler
  app.use((err, req, res, next) => {
    console.error('[ERROR]', err);
    if (req.xhr || (req.headers.accept && req.headers.accept.includes('application/json'))) {
      return res.status(500).json({ ok: false, message: 'Đã xảy ra lỗi máy chủ.' });
    }
    res.status(500).render('errors/500', {
      title: 'Lỗi hệ thống (500)',
      errorMessage: process.env.NODE_ENV === 'production' ? 'Vui lòng thử lại sau.' : err.message,
    });
  });

  return app;
}

const defaultApp = createApp();
defaultApp.createApp = createApp;

module.exports = defaultApp;
