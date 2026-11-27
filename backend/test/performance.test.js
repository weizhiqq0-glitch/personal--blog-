const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const http = require('node:http');
const { PGlite } = require('@electric-sql/pglite');
const { createPostgresDatabase } = require('../postgres');
const { createApp } = require('../app');
const { tokenHash } = require('../security');
const { png, jpeg, dataUrl } = require('./image-fixtures');

for (const engine of ['sqlite', 'pglite']) test(engine + ' 性能调整保留摘要、统计、图片条件请求及权限语义', async () => {
  const pg = engine === 'pglite' ? new PGlite() : null;
  const database = pg ? createPostgresDatabase({ async query(sql, values) { const r = await pg.query(sql, values); return { ...r, rowCount: r.affectedRows }; }, async end() { await pg.close(); } }) : undefined;
  const app = createApp({ dbPath: ':memory:', ...(database ? { database } : {}), authLimit(req, res, next) { next(); } });
  const db = app.locals.db; await db.ready;
  await db.prepare('INSERT INTO users(username,password_hash,role,verified_at) VALUES (?,?,?,?)').run('测试站主', 'test-only', 'owner', '2026-01-01');
  await db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(tokenHash('performance-owner'), 1, Date.now() + 3600000);
  const contents = ['😀'.repeat(150) + '正文'.repeat(2000), '中文abc'.repeat(1000)];
  for (const content of contents) await db.prepare('INSERT INTO articles(title,content,tags,author_id) VALUES (?,?,?,?)').run('摘要测试', content, '["性能"]', 1);
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const call = (path, options = {}) => fetch(base + '/api' + path, { ...options, headers: { Authorization: 'Bearer performance-owner', ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers } });
  // Native HTTP avoids fetch's implicit Cache-Control:no-cache on conditional requests.
  const conditional = (path, etag, token = 'performance-owner') => new Promise((resolve, reject) => {
    const req = http.get(base + '/api' + path, { headers: { 'If-None-Match': etag, ...(token ? { Authorization: 'Bearer ' + token } : {}) } }, res => {
      const chunks = []; res.on('data', chunk => chunks.push(chunk)); res.on('end', () => resolve({ status: res.statusCode, bytes: Buffer.concat(chunks), headers: res.headers }));
    }); req.on('error', reject);
  });
  try {
    await call('/health');
    const originalPrepare = db.prepare.bind(db), statements = [];
    db.prepare = sql => {
      statements.push(sql); const statement = originalPrepare(sql);
      if (sql.startsWith('SELECT (SELECT COUNT(*)')) return { ...statement, async get(...values) {
        const row = await statement.get(...values);
        // Match pg/Neon int8 string results, even when the isolated engine
        // happens to parse int8 as Number (PGlite does).
        return Object.fromEntries(Object.entries(row).map(([key, value]) => [key, String(value)]));
      } };
      return statement;
    };
    const stats = await call('/stats');
    assert.deepEqual(await stats.json(), { articles: 2, comments: 0, users: 1 });
    assert.equal(statements.filter(sql => sql.includes('COUNT(*)') && sql.includes('FROM articles')).length, 1);
    assert.equal(statements.filter(sql => /SELECT COUNT\(\*\) AS n FROM (articles|comments|users)$/.test(sql)).length, 0);
    const list = await (await call('/articles')).json();
    assert.equal(list.length, 2);
    assert.ok(statements.some(sql => sql.includes('substr(a.content,1,140)')));
    for (const item of list) {
      assert.equal('content' in item, false);
      assert.deepEqual(item.tags, ['性能']);
      const detail = await (await call('/articles/' + item.id)).json();
      assert.equal(detail.content, contents[item.id - 1]);
      assert.equal(item.summary, detail.content.slice(0, 140));
    }
    assert.equal((await call('/avatars/me', { method: 'PUT', body: JSON.stringify({ image: dataUrl(png) }) })).status, 200);
    const upload = await call('/content-media', { method: 'POST', body: JSON.stringify({ image: dataUrl(png), purpose: 'article' }) });
    assert.equal(upload.status, 201); const media = (await upload.json()).path;
    assert.equal((await call('/management/appearance', { method: 'PUT', body: JSON.stringify({ image: dataUrl(png) }) })).status, 200);
    for (const path of ['/avatars/1?v=1', media, '/appearance/media?v=1']) {
      const first = await call(path); assert.equal(first.status, 200);
      assert.match(first.headers.get('cache-control'), /^private, no-cache, must-revalidate$/);
      const etag = first.headers.get('etag'); assert.ok(etag);
      assert.deepEqual(Buffer.from(await first.arrayBuffer()), png);
      const cached = await conditional(path, etag);
      assert.equal(cached.status, 304); assert.equal(cached.bytes.length, 0);
      if (path.startsWith('/avatars')) {
        await call('/avatars/me', { method: 'DELETE' });
        assert.equal((await conditional(path, etag)).status, 404);
      } else if (path.startsWith('/appearance')) {
        assert.equal((await call('/management/appearance', { method: 'PUT', body: JSON.stringify({ image: dataUrl(jpeg, 'image/jpeg') }) })).status, 200);
        const replaced = await conditional(path, etag); assert.equal(replaced.status, 200);
        assert.notEqual(replaced.headers.etag, etag);
        await call('/management/appearance', { method: 'DELETE' });
        assert.equal((await conditional(path, etag)).status, 404);
      } else {
        // Reference safety is separately covered by the complete stage 5 suite.
        await db.prepare('DELETE FROM content_media WHERE media_key=?').run(path.split('/').at(-1));
        assert.equal((await conditional(path, etag)).status, 404);
      }
    }
    // Conditional requests cannot bypass the global account checks.
    await call('/avatars/me', { method: 'PUT', body: JSON.stringify({ image: dataUrl(png) }) });
    const etag = (await call('/avatars/1')).headers.get('etag');
    await db.prepare('UPDATE users SET banned=1 WHERE id=1').run();
    assert.equal((await conditional('/avatars/1', etag)).status, 403);
  } finally { await new Promise(resolve => server.close(resolve)); await db.close(); }
});
