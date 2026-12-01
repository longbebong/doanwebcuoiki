const session = require('express-session');
const { query } = require('./pool');

class PgSessionStore extends session.Store {
  constructor() {
    super();
    this._cleanupTimer = setInterval(() => {
      query('DELETE FROM user_sessions WHERE expire < NOW()').catch(() => {});
    }, 15 * 60 * 1000);
    if (this._cleanupTimer.unref) this._cleanupTimer.unref();
  }

  get(sid, cb) {
    query('SELECT sess FROM user_sessions WHERE sid = $1 AND expire > NOW()', [sid])
      .then((res) => {
        if (!res.rows.length) return cb(null, null);
        const sess = typeof res.rows[0].sess === 'string'
          ? JSON.parse(res.rows[0].sess)
          : res.rows[0].sess;
        cb(null, sess);
      })
      .catch((err) => cb(err));
  }

  set(sid, sess, cb) {
    const maxAge = sess && sess.cookie && sess.cookie.maxAge ? sess.cookie.maxAge : 24 * 60 * 60 * 1000;
    const expire = new Date(Date.now() + maxAge);
    query(
      `INSERT INTO user_sessions (sid, sess, expire)
       VALUES ($1, $2::jsonb, $3)
       ON CONFLICT (sid) DO UPDATE SET sess = EXCLUDED.sess, expire = EXCLUDED.expire`,
      [sid, JSON.stringify(sess), expire.toISOString()]
    )
      .then(() => cb && cb(null))
      .catch((err) => cb && cb(err));
  }

  destroy(sid, cb) {
    query('DELETE FROM user_sessions WHERE sid = $1', [sid])
      .then(() => cb && cb(null))
      .catch((err) => cb && cb(err));
  }

  touch(sid, sess, cb) {
    const maxAge = sess && sess.cookie && sess.cookie.maxAge ? sess.cookie.maxAge : 24 * 60 * 60 * 1000;
    const expire = new Date(Date.now() + maxAge);
    query('UPDATE user_sessions SET expire = $2 WHERE sid = $1', [sid, expire.toISOString()])
      .then(() => cb && cb(null))
      .catch((err) => cb && cb(err));
  }
}

module.exports = { PgSessionStore };
