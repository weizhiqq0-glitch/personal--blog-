const { neon } = require('@neondatabase/serverless');
const { createPostgresDatabase } = require('./postgres');

function openNeon(connectionString, { initialize = false } = {}) {
  const url = new URL(connectionString);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname.endsWith('.neon.tech')) {
    throw Error('请使用 Neon 提供的 PostgreSQL 连接串');
  }
  const sql = neon(connectionString, { fullResults: true });
  return createPostgresDatabase({
    query(text, values) { return sql.transaction([sql.query("SELECT set_config('lock_timeout','1500ms',true),set_config('statement_timeout','8000ms',true)"),sql.query(text,values)],{fetchOptions:{signal:AbortSignal.timeout(12000)}}).then(rows=>rows[1]); },
    batch(queries) {return sql.transaction([sql.query("SELECT set_config('lock_timeout','1500ms',true),set_config('statement_timeout','8000ms',true)"),...queries.map(q=>sql.query(q.text,q.values))],{fetchOptions:{signal:AbortSignal.timeout(12000)}}).then(rows=>rows.slice(1));},
    async end() {}, // HTTP queries do not keep a TCP connection open.
  }, { initialize });
}
module.exports = { openNeon };
