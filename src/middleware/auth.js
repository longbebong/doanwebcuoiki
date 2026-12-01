const crypto = require('crypto');

function attachLocals(req, res, next) {
  // Flash messages stored in session
  res.locals.flash = req.session.flash || {};
  delete req.session.flash;

  req.flash = (type, message) => {
    if (!req.session.flash) req.session.flash = {};
    if (!req.session.flash[type]) req.session.flash[type] = [];
    req.session.flash[type].push(message);
  };

  // Current user from session
  res.locals.currentUser = req.session.user || null;
  res.locals.currentPath = req.path;

  // CSRF Token
  if (!req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(24).toString('hex');
  }
  res.locals.csrfToken = req.session.csrfToken;

  // Formatting helpers
  res.locals.fmt = require('../utils/format');
  next();
}

function verifyCsrf(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  // Allow JSON API calls that send X-CSRF-Token header or form _csrf field
  const token =
    (req.body && req.body._csrf) ||
    req.headers['x-csrf-token'] ||
    req.query._csrf;

  if (!token || token !== req.session.csrfToken) {
    if (req.xhr || (req.headers.accept && req.headers.accept.includes('application/json'))) {
      return res.status(403).json({ ok: false, message: 'Phiên làm việc không hợp lệ (CSRF). Vui lòng tải lại trang.' });
    }
    req.flash('error', 'Phiên biểu mẫu đã hết hạn. Vui lòng thử lại.');
    return res.redirect(req.get('Referrer') || '/');
  }
  return next();
}

function requireAuth(req, res, next) {
  if (!req.session.user) {
    req.session.returnTo = req.originalUrl;
    req.flash('warning', 'Vui lòng đăng nhập để tiếp tục.');
    return res.redirect('/auth/login');
  }
  return next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.session.user) {
      req.session.returnTo = req.originalUrl;
      req.flash('warning', 'Vui lòng đăng nhập để truy cập trang này.');
      return res.redirect('/auth/login');
    }
    if (!roles.includes(req.session.user.role)) {
      return res.status(403).render('errors/403', {
        title: 'Không có quyền truy cập',
        layout: 'main',
      });
    }
    return next();
  };
}

module.exports = {
  attachLocals,
  verifyCsrf,
  requireAuth,
  requireRole,
};
