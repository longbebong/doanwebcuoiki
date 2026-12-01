const express = require('express');
const { query } = require('../db/pool');

const staticRouter = express.Router();

// Các trang tĩnh sử dụng Tailwind CSS (layout: 'static') — Module 2
staticRouter.get('/gioi-thieu', async (req, res, next) => {
  try {
    const stats = (
      await query(
        `SELECT
          (SELECT COUNT(*)::int FROM stations WHERE is_active = TRUE) AS stations_count,
          (SELECT COUNT(*)::int FROM routes WHERE is_active = TRUE) AS routes_count,
          (SELECT COUNT(*)::int FROM buses WHERE status = 'active') AS buses_count`
      )
    ).rows[0];
    res.render('static/about', { title: 'Giới thiệu ViệtBus Express', layout: 'static', stats });
  } catch (err) {
    next(err);
  }
});

staticRouter.get('/tin-tuc', async (req, res, next) => {
  try {
    const category = req.query.category || '';
    const params = [];
    let where = 'WHERE is_published = TRUE';
    if (['news', 'promotion', 'guide'].includes(category)) {
      params.push(category);
      where += ` AND category = $${params.length}`;
    }
    const articles = (await query(`SELECT * FROM articles ${where} ORDER BY published_at DESC`, params)).rows;
    const promotions = (
      await query('SELECT * FROM promotions WHERE is_active = TRUE AND valid_to >= NOW() ORDER BY created_at DESC')
    ).rows;
    res.render('static/news', {
      title: 'Tin tức & Khuyến mãi',
      layout: 'static',
      articles,
      promotions,
      activeCategory: category,
    });
  } catch (err) {
    next(err);
  }
});

staticRouter.get('/tin-tuc/:slug', async (req, res, next) => {
  try {
    const aRes = await query('SELECT * FROM articles WHERE slug = $1 AND is_published = TRUE', [req.params.slug]);
    if (!aRes.rows.length) {
      return res.status(404).render('errors/404', { title: 'Không tìm thấy bài viết', layout: 'main' });
    }
    const related = (
      await query('SELECT * FROM articles WHERE slug <> $1 AND is_published = TRUE ORDER BY published_at DESC LIMIT 3', [
        req.params.slug,
      ])
    ).rows;
    res.render('static/article-detail', {
      title: aRes.rows[0].title,
      layout: 'static',
      article: aRes.rows[0],
      related,
    });
  } catch (err) {
    next(err);
  }
});

staticRouter.get('/faq', async (req, res, next) => {
  try {
    const faqs = (await query('SELECT * FROM faqs WHERE is_published = TRUE ORDER BY sort_order, id')).rows;
    res.render('static/faq', { title: 'Câu hỏi thường gặp (FAQ)', layout: 'static', faqs });
  } catch (err) {
    next(err);
  }
});

staticRouter.get('/chinh-sach', async (req, res, next) => {
  try {
    const policies = (await query('SELECT * FROM policies WHERE is_published = TRUE ORDER BY sort_order, id')).rows;
    res.render('static/policies', { title: 'Chính sách & Quy định', layout: 'static', policies });
  } catch (err) {
    next(err);
  }
});

staticRouter.get('/lien-he', async (req, res, next) => {
  try {
    const stations = (await query('SELECT * FROM stations WHERE is_active = TRUE ORDER BY city, name')).rows;
    res.render('static/contact', { title: 'Liên hệ hỗ trợ', layout: 'static', stations });
  } catch (err) {
    next(err);
  }
});

module.exports = { staticRouter };
