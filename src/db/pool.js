require('dotenv').config();
const path = require('path');
const fs = require('fs');
const { Pool } = require('pg');

const usePglite = String(process.env.USE_PGLITE || 'false').toLowerCase() === 'true';

let pgPool = null;
let pgliteInstance = null;
let pgliteInitPromise = null;

async function getPglite() {
  if (pgliteInstance) return pgliteInstance;
  if (!pgliteInitPromise) {
    pgliteInitPromise = (async () => {
      const { PGlite } = require('@electric-sql/pglite');
      const dataDir = process.env.PGLITE_DIR || path.join(process.cwd(), 'data', 'pgdata');
      if (dataDir !== 'memory://') {
        fs.mkdirSync(dataDir, { recursive: true });
      }
      const db = new PGlite(dataDir === 'memory://' ? undefined : dataDir);
      await db.waitReady;
      pgliteInstance = db;
      return db;
    })();
  }
  return pgliteInitPromise;
}

function getPgPool() {
  if (!pgPool) {
    const connectionString = process.env.DATABASE_URL;
    const isRemote =
      (connectionString && !connectionString.includes('localhost') && !connectionString.includes('@db:')) ||
      String(process.env.PGSSL || '').toLowerCase() === 'true';

    pgPool = new Pool(
      connectionString
        ? {
            connectionString,
            ...(isRemote ? { ssl: { rejectUnauthorized: false } } : {}),
          }
        : {
            host: process.env.PGHOST || 'localhost',
            port: Number(process.env.PGPORT || 5432),
            user: process.env.PGUSER || 'vietbus',
            password: process.env.PGPASSWORD || 'vietbus123',
            database: process.env.PGDATABASE || 'vietbus_db',
            ...(isRemote ? { ssl: { rejectUnauthorized: false } } : {}),
          }
    );
  }
  return pgPool;
}

async function query(text, params = []) {
  if (usePglite) {
    const db = await getPglite();
    const res = await db.query(text, params);
    return {
      rows: res.rows || [],
      rowCount: res.affectedRows ?? (res.rows ? res.rows.length : 0),
    };
  }
  return getPgPool().query(text, params);
}

async function execSql(sql) {
  if (usePglite) {
    const db = await getPglite();
    return db.exec(sql);
  }
  return getPgPool().query(sql);
}

async function withTransaction(fn) {
  if (usePglite) {
    const db = await getPglite();
    return db.transaction(async (tx) => {
      const client = {
        query: async (text, params = []) => {
          const res = await tx.query(text, params);
          return {
            rows: res.rows || [],
            rowCount: res.affectedRows ?? (res.rows ? res.rows.length : 0),
          };
        },
      };
      return fn(client);
    });
  }
  const client = await getPgPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function closePool() {
  if (pgPool) {
    await pgPool.end();
    pgPool = null;
  }
  if (pgliteInstance) {
    await pgliteInstance.close();
    pgliteInstance = null;
    pgliteInitPromise = null;
  }
}

module.exports = {
  query,
  execSql,
  withTransaction,
  closePool,
  usePglite,
};
