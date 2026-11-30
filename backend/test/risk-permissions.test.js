const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { PGlite } = require('@electric-sql/pglite');
const { openDatabase } = require('../database');
const { createPostgresDatabase } = require('../postgres');
const { createApp } = require('../app');
const { tokenHash } = require('../security');
const { png, dataUrl } = require('./image-fixtures');

for (const engine of ['sqlite', 'pglite']) test(engine + '：阶段16高风险操作原有后端权限矩阵', async t => {
  const pg = engine === 'pglite' ? new PGlite() : null;
  const db = pg ? createPostgresDatabase({ async query(sql, values) { const r = await pg.query(sql, values); return { ...r, rowCount: r.affectedRows }; }, async end() { await pg.close(); } }) : openDatabase(':memory:');
  t.after(() => db.close()); await db.ready;
  const roles = ['owner', 'admin', 'restricted', 'user', 'target', 'peer'];
  for (const [i, name] of roles.entries()) {
    await db.prepare('INSERT INTO users(username,password_hash,role,verified_at,permissions) VALUES (?,?,?,?,?)').run(name, 'test-only', name === 'owner' ? 'owner' : ['admin', 'restricted', 'peer'].includes(name) ? 'admin' : 'user', '2026-01-01', name === 'restricted' ? '{"user.ban":false,"visitor.ban":false,"site.manage":false}' : '{}');
    await db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(tokenHash('risk-' + name), i + 1, Date.now() + 3600000);
  }
  const app = createApp({ database: db, origins: 'http://risk.invalid', authLimit(req, res, next) { next(); } });
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening'); t.after(() => new Promise(resolve => server.close(resolve)));
  async function call(path, name = 'owner', method = 'GET', body, headers = {}) {
    if(path==='/management/role-policy'&&method==='PUT'&&body){const current=await call(path,name);body={...body,version:current.data.version};}
    // V2 writes explicitly bind confirmation to the current authorization revision.
    if(body&&/^\/management\/users\/\d+(\/ban)?$/.test(path)&&['PATCH','POST'].includes(method)&&body.version===undefined){let row;try{row=await db.prepare('SELECT MAX(version) AS n FROM authorization_revisions WHERE subject=?').get('user:'+path.split('/')[3]);}catch(e){if(!/does not exist|no such table/.test(e.message))throw e;}body={...body,version:Number(row?.n||0)};}

    const res = await fetch('http://127.0.0.1:' + server.address().port + '/api' + path, { method, headers: { 'Content-Type': 'application/json', ...(name ? { Authorization: 'Bearer risk-' + name } : {}), ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: res.status, data: res.status === 204 ? null : await res.json() };
  }
  const visitor = 'd'.repeat(64), key = tokenHash(visitor);
  await call('/visits', null, 'POST', { engaged: true }, { Origin: 'http://risk.invalid', 'X-Visitor-Token': visitor });
  for (const name of ['owner', 'admin', 'restricted', 'user', null]) await t.test(String(name) + '：直接写API不依赖前端确认授权', async () => {
    const staff = name === 'owner' || name === 'admin', owner = name === 'owner', denied = name ? 403 : 401;
    for (const banned of [true, false]) {
      const account = await call('/management/users/5/ban', name, 'POST', { banned, reason: '隔离测试原因' });
      assert.equal(account.status, staff ? 200 : denied);
      if (staff) { const row = await db.prepare('SELECT banned,ban_reason FROM users WHERE id=5').get(); assert.equal(!!row.banned, banned); assert.equal(row.ban_reason, '隔离测试原因'); }
      assert.equal((await call('/management/visitors/' + key + '/ban', name, 'POST', { banned, reason: '访客原因' })).status, staff ? 200 : denied);
    }
    assert.equal((await call('/management/users/5', name, 'PATCH', { role: 'admin', permissions: { 'article.read': false } })).status, owner ? 200 : denied);
    if (owner) assert.equal((await call('/management/users/5', name, 'PATCH', { role: 'user', permissions: {} })).status, 200);
    assert.equal((await call('/management/role-policy', name, 'PUT', { enabled: { 'article.read': false, 'comment.read': false, 'comment.create': false } })).status, owner ? 200 : denied);
    assert.equal((await call('/management/appearance', name, 'PUT', { image: dataUrl(png) })).status, staff ? 200 : denied);
    assert.equal((await call('/management/appearance', name, 'DELETE')).status, staff ? 200 : denied);
  });
  await t.test('保留同级/自身/站主保护、封禁会话失效、原因验证与设备密码边界', async () => {
    for (const id of [1, 2, 6]) assert.equal((await call('/management/users/' + id + '/ban', 'admin', 'POST', { banned: true })).status, 403);
    assert.equal((await call('/management/users/1/ban', 'owner', 'POST', { banned: true })).status, 403);
    assert.equal((await call('/management/users/1', 'owner', 'PATCH', { role: 'user' })).status, 403);
    assert.equal((await call('/management/users/5', 'owner', 'PATCH', { role: 'owner' })).status, 400);
    assert.equal((await call('/management/users/5/ban', 'owner', 'POST', { banned: true, reason: 'a'.repeat(201) })).status, 400);
    assert.equal((await call('/management/users/5/ban', 'admin', 'POST', { banned: true })).status, 200);
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id=5').get()).n, 0);
    assert.equal((await call('/management/users/5/ban', 'admin', 'POST', { banned: false })).status, 200);
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id=5').get()).n, 0);
    assert.equal((await call('/management/visitors/' + key + '/ban', 'owner', 'POST', { banned: true }, { 'X-Visitor-Token': visitor })).status, 400);
    assert.equal((await call('/management/trusted-device', 'owner', 'POST', { currentPassword: 'incorrect' }, { 'X-Owner-Device': 'a'.repeat(64) })).status, 403);
    assert.equal((await call('/management/login-reports', 'owner')).status, 403);
    assert.equal((await call('/management/role-policy', 'admin')).status, 403);
    assert.equal((await call('/management/appearance', 'restricted', 'PUT', { kind: 'image', url: 'https://example.invalid/bg.png' })).status, 403);
  });
});
