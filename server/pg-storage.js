// Keeps the documents in a Postgres database (for hosts that wipe local files, such as Render).
// store.js works from memory; this module loads everything at start and writes each change back.
// Deleted documents stay as empty markers for a while, so that during an update, when the old and
// new copies of the site overlap for a minute, neither brings a deleted document back.
const crypto = require('crypto');
const { Pool } = require('pg');

const KINDS = ['users', 'quizzes', 'results', 'feedback'];
const TOMBSTONE_DAYS = 7;
const SYNC_MS = 10_000;
const SYNC_FOR_MS = Number(process.env.DB_SYNC_FOR_MS) || 5 * 60_000;

// Postgres refuses these two kinds of broken characters
const clean = (_, v) => (typeof v === 'string' ? v.replaceAll('\u0000', '').toWellFormed() : v);

function createPgStorage(url) {
  const me = crypto.randomBytes(6).toString('hex');
  // few, short-lived connections: free databases sleep when nobody is connected
  const pool = new Pool({ connectionString: url, max: 2, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 15_000, keepAlive: true });
  pool.on('error', (err) => console.error('Database connection dropped:', err.message)); // reopened on next use

  const dirty = new Map(); // "kind/id" -> [kind, id]
  const touched = new Set(); // changed by this copy, so memory is newer than anything pulled
  let docs = null;
  let timer = null;
  let writing = null;
  let failures = 0;
  let seenAt = null;
  let syncing = true;

  async function start(db) {
    docs = db;
    for (let attempt = 1; ; attempt++) {
      try {
        const enc = (await pool.query('SHOW server_encoding')).rows[0].server_encoding;
        if (enc !== 'UTF8') throw Object.assign(new Error(`the database uses ${enc}; it must use UTF8 or Hindi and other scripts can't be saved`), { fatal: true });
        await pool.query(`CREATE TABLE IF NOT EXISTS quizit_docs (
          kind text NOT NULL, id text NOT NULL, data jsonb, writer text NOT NULL,
          updated_at timestamptz NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY (kind, id))`);
        await pool.query(`DELETE FROM quizit_docs WHERE data IS NULL AND updated_at < now() - interval '${TOMBSTONE_DAYS} days'`);
        seenAt = (await pool.query(`SELECT (clock_timestamp() - interval '30 seconds')::text AS t`)).rows[0].t;
        const { rows } = await pool.query('SELECT kind, id, data FROM quizit_docs WHERE data IS NOT NULL');
        for (const r of rows) if (KINDS.includes(r.kind)) docs[r.kind][r.id] = r.data;
        console.log(`Loaded ${rows.length} records from the database.`);
        break;
      } catch (err) {
        if (attempt >= 5 || err.fatal) throw err;
        console.error(`Database not reachable yet (${err.message}). Trying again...`);
        await new Promise((r) => setTimeout(r, attempt * 2000));
      }
    }
    const sync = setInterval(() => pull().catch(() => {}), SYNC_MS);
    setTimeout(() => { clearInterval(sync); syncing = false; touched.clear(); }, SYNC_FOR_MS).unref();
    sync.unref();
  }

  // changes made by the previous copy of the site while this one was starting
  async function pull() {
    const { rows } = await pool.query(
      'SELECT kind, id, data, updated_at::text AS at FROM quizit_docs WHERE updated_at >= $1::timestamptz AND writer <> $2 ORDER BY updated_at', [seenAt, me]);
    for (const r of rows) {
      if (!KINDS.includes(r.kind) || touched.has(`${r.kind}/${r.id}`)) continue;
      if (r.data) docs[r.kind][r.id] = r.data; else delete docs[r.kind][r.id];
    }
  }

  function changed(kind, id) {
    if (syncing) touched.add(`${kind}/${id}`);
    dirty.set(`${kind}/${id}`, [kind, id]);
    schedule(300);
  }

  function schedule(ms) {
    if (timer) return;
    timer = setTimeout(() => { timer = null; flush().catch(() => {}); }, ms);
  }

  async function writeBatch(batch) {
    const rows = batch.map(([kind, id]) => ({ kind, id, data: docs[kind][id] ?? null }));
    // one statement, so a batch is saved completely or not at all
    await pool.query(`INSERT INTO quizit_docs (kind, id, data, writer)
      SELECT x.kind, x.id, NULLIF(x.data, 'null'::jsonb), $2 FROM jsonb_to_recordset($1::jsonb) AS x(kind text, id text, data jsonb)
      ON CONFLICT (kind, id) DO UPDATE SET data = EXCLUDED.data, writer = EXCLUDED.writer, updated_at = clock_timestamp()`,
    [JSON.stringify(rows, clean), me]);
  }

  // Saves everything that is waiting. Rejects if the database can't be reached; nothing is lost
  // from memory in that case, and it is tried again shortly.
  function flush() {
    writing = (writing || Promise.resolve()).catch(() => {}).then(async () => {
      let oneByOne = false;
      while (dirty.size) {
        const batch = [...dirty.values()].slice(0, oneByOne ? 1 : 20);
        for (const [k, id] of batch) dirty.delete(`${k}/${id}`);
        try {
          await writeBatch(batch);
          if (failures) console.log('Database is reachable again. Everything is saved.');
          failures = 0;
        } catch (err) {
          // the database is fine but refuses this data: find the record, and don't let it block the others
          if (/^(22|54)/.test(err.code || '')) {
            if (batch.length > 1) {
              oneByOne = true;
              for (const [k, id] of batch) dirty.set(`${k}/${id}`, [k, id]);
            } else console.error(`The database refused ${batch[0].join('/')}: ${err.message}`);
            continue;
          }
          for (const [k, id] of batch) dirty.set(`${k}/${id}`, [k, id]);
          failures++;
          console.error(`Could not save to the database (try ${failures}): ${err.message}`);
          schedule(Math.min(30_000, 1000 * 2 ** Math.min(failures, 5)));
          throw err;
        }
      }
    });
    return writing;
  }

  return { start, changed, flush, close: () => pool.end(), pending: () => dirty.size };
}

module.exports = { createPgStorage };
