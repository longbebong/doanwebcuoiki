const fs = require('fs');
const path = require('path');
const { query, execSql, closePool } = require('./pool');

async function initDb() {
  try {
    const check = await query("SELECT to_regclass('public.users') AS tbl");
    if (check.rows[0] && check.rows[0].tbl) {
      console.log('[DB] Schema PostgreSQL đã tồn tại, bỏ qua khởi tạo DDL.');
      return;
    }
  } catch (_) {}

  const schemaPath = path.join(__dirname, 'schema.sql');
  const sql = fs.readFileSync(schemaPath, 'utf8');
  await execSql(sql);
  console.log('[DB] Đã khởi tạo schema PostgreSQL thành công.');
}

if (require.main === module) {
  initDb()
    .then(() => closePool())
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[DB] Lỗi khởi tạo schema:', err);
      process.exit(1);
    });
}

module.exports = { initDb };
