const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { PGlite } = require('@electric-sql/pglite');
const { openDatabase } = require('../database');
const { createPostgresDatabase } = require('../postgres');
const { createApp } = require('../app');
const { tokenHash } = require('../security');
const { png, dataUrl } = require('./image-fixtures');

for (const engine of ['sqlite', 'pglite']) test(engine + '：文章前台阅读与后台管理权限隔离', async t => {
  const pg = engine === 'pglite' ? new PGlite() : null;
  const db = pg ? createPostgresDatabase({ async query(sql, values) { const r = await pg.query(sql, values); return { ...r, rowCount: r.affectedRows }; }, async end() { await pg.close(); } }) : openDatabase(':memory:');
  t.after(() => db.close()); await db.ready;
  const fixtures = [
    ['owner', 'owner', false, false],
    ['read', 'admin', true, false], ['manage', 'admin', false, true],
    ['both', 'admin', true, true], ['neither', 'admin', false, false],
    ['user-read', 'user', true, true], ['user-denied', 'user', false, true],
  ];
  const ids = {};
  for (const [name, role, read, manage] of fixtures) {
    const result = await db.prepare('INSERT INTO users(username,password_hash,role,verified_at,permissions) VALUES (?,?,?,?,?)')
      .run(name, 'isolated-only', role, '2026-01-01', JSON.stringify({ 'article.read': read, 'article.manage': manage, 'site.manage': false }));
    ids[name] = Number(result.lastInsertRowid);
    await db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(tokenHash('article-test-' + name), ids[name], Date.now() + 3600000);
  }
  await db.prepare('INSERT INTO articles(title,content,tags,author_id) VALUES (?,?,?,?)').run('隔离权限文章', '正文内容', '["权限"]', ids.owner);
  const app = createApp({ database: db, origins: 'http://article-test.invalid', authLimit(req, res, next) { next(); } });
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  async function call(path, name = 'owner', method = 'GET', body, headers = {}) {
    if(path==='/management/role-policy'&&method==='PUT'&&body){const current=await call(path,name);body={...body,version:current.data.version};}
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api' + path, {
      method, headers: { 'Content-Type': 'application/json', ...(name ? { Authorization: 'Bearer article-test-' + name } : {}), ...headers },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: response.status, data: (response.headers.get('content-type') || '').includes('json') && method !== 'HEAD' ? await response.json() : Buffer.from(await response.arrayBuffer()) };
  }
  const body = { title: '组合权限发布', content: '组合权限正文', tags: ['测试'] };
  for (const [name, role, read, manage] of [...fixtures, ['guest', null, true, false]]) await t.test(name + '：菜单权限数据、列表详情、搜索及直接写请求', async () => {
    const auth = role ? name : null;
    const canRead = role === 'owner' || read;
    const canManage = role === 'owner' || (role === 'admin' && manage);
    const denied = role ? 403 : 401;
    if (role) {
      const me = await call('/auth/me', auth);
      assert.equal(me.status, 200);
      assert.equal(me.data.permissions.includes('article.read'), canRead);
      assert.equal(me.data.permissions.includes('article.manage'), canManage, '普通用户伪造管理覆盖必须无效');
    }
    for (const path of ['/articles', '/articles/1', '/search?q=' + encodeURIComponent('正文')]) {
      const result = await call(path, auth);
      assert.equal(result.status, canRead ? 200 : 403, path);
      if (!canRead) assert.deepEqual(Object.keys(result.data), ['error']);
    }
    for (const path of ['/management/articles', '/management/articles/1']) {
      const result = await call(path, auth);
      assert.equal(result.status, canManage ? 200 : denied, path);
      assert.equal((await call(path, auth, 'HEAD')).status, canManage ? 200 : denied);
      if (!canManage) assert.deepEqual(Object.keys(result.data), ['error']);
      else if (path.endsWith('/1')) assert.equal(result.data.content, '正文内容');
      else { assert.equal(result.data[0].summary, '正文内容'); assert.equal('content' in result.data[0], false); }
    }
    const created = await call('/articles', auth, 'POST', body);
    assert.equal(created.status, canManage ? 201 : denied);
    if (canManage) {
      const id = created.data.id;
      assert.equal((await call('/management/articles/' + id, auth)).data.title, body.title);
      assert.equal((await call('/articles/' + id, auth)).status, canRead ? 200 : 403);
      assert.equal((await call('/articles/' + id, auth, 'PUT', { ...body, title: '已编辑发布' })).data.title, '已编辑发布');
      assert.equal((await call('/articles/' + id, auth, 'DELETE')).status, 204);
      assert.equal((await call('/management/articles/' + id, auth)).status, 404);
    } else {
      assert.equal((await call('/articles/1', auth, 'PUT', body)).status, denied);
      assert.equal((await call('/articles/1', auth, 'DELETE')).status, denied);
      assert.equal((await call('/articles/1', 'owner')).data.title, '隔离权限文章');
    }
  });
  await t.test('前台上下文伪造不会把manage提升为read，后台无匹配路由不回落到公开读取', async () => {
    for (const path of ['/articles?management=true', '/articles/1?context=admin', '/search?q=正文&admin=true']) {
      assert.equal((await call(path, 'manage', 'GET', undefined, { Referer: 'http://article-test.invalid/#/admin/articles', 'X-Admin': 'true' })).status, 403);
    }
    assert.equal((await call('/management/articles/not-an-id', 'manage')).status, 404);
    assert.equal((await call('/management/articles/2147483647', 'manage')).status, 404);
    assert.equal((await call('/management/articles/1', null, 'GET', undefined, { Authorization: 'Bearer invalid', 'X-Role': 'owner' })).status, 401);
  });
  await t.test('权限变更同一会话立即生效，不自动改写覆盖或默认角色策略', async () => {
    const original = (await db.prepare('SELECT permissions FROM users WHERE id=?').get(ids.manage)).permissions;
    await db.prepare('UPDATE users SET permissions=? WHERE id=?').run('{"article.manage":false,"article.read":true}', ids.manage);
    assert.equal((await call('/management/articles', 'manage')).status, 403);
    assert.equal((await call('/articles', 'manage')).status, 200);
    await db.prepare('UPDATE users SET permissions=? WHERE id=?').run(original, ids.manage);
    assert.equal((await call('/management/articles', 'manage')).status, 200);
    assert.equal((await call('/articles', 'manage')).status, 403);
    assert.equal((await db.prepare('SELECT permissions FROM users WHERE id=?').get(ids.owner)).permissions, '{"article.read":false,"article.manage":false,"site.manage":false}');
    const policy = { 'article.read': false, 'comment.read': true, 'comment.create': true };
    assert.equal((await call('/management/role-policy', 'owner', 'PUT', { enabled: policy })).status, 200);
    assert.equal((await call('/articles', 'user-read')).status, 403);
    assert.equal((await call('/management/articles', 'user-read')).status, 403);
    assert.equal((await call('/management/articles', 'manage')).status, 200);
  });
  await t.test('既有访客封禁策略拒绝公开阅读及管理，站主仍保留最高权限', async () => {
    const visitor = 'b'.repeat(64), headers = { 'X-Visitor-Token': visitor, Origin: 'http://article-test.invalid' };
    assert.equal((await call('/visits', null, 'POST', { engaged: true }, headers)).status, 204);
    assert.equal((await call('/management/visitors/' + tokenHash(visitor) + '/ban', 'owner', 'POST', { banned: true })).status, 200);
    for (const path of ['/articles', '/articles/1', '/management/articles']) assert.equal((await call(path, null, 'GET', undefined, headers)).status, 403);
    assert.equal((await call('/management/articles', 'owner', 'GET', undefined, headers)).status, 200);
    assert.equal((await call('/management/visitors/' + tokenHash(visitor) + '/ban', 'owner', 'POST', { banned: false })).status, 200);
    assert.equal((await call('/articles', null, 'GET', undefined, headers)).status, 200);
  });
  await t.test('manage-only图片上传及已有图片引用正常，评论仍独立鉴权，删除保留共享图片', async () => {
    const uploaded = await call('/content-media', 'manage', 'POST', { purpose: 'article', name: '正文.png', image: dataUrl(png) });
    assert.equal(uploaded.status, 201);
    const image = '/api' + uploaded.data.path;
    const first = await call('/articles', 'manage', 'POST', { ...body, content: '![图片](' + image + ')' });
    const second = await call('/articles', 'owner', 'POST', { ...body, content: image });
    assert.equal(first.status, 201); assert.equal(second.status, 201);
    assert.match((await call('/management/articles/' + first.data.id, 'manage')).data.content, /content-media/);
    assert.deepEqual((await call(uploaded.data.path, null)).data, png);
    for (const name of ['read', 'user-read', null]) assert.equal((await call('/content-media', name, 'POST', { purpose: 'article', image: dataUrl(png) })).status, name ? 403 : 401);
    assert.equal((await call('/content-media', 'manage', 'POST', { purpose: 'site', image: dataUrl(png) })).status, 403);
    assert.equal((await call('/content-media/management', 'manage')).status, 403);
    const comment = await call('/articles/' + first.data.id + '/comments', 'manage', 'POST', { content: '保留原有独立评论规则' });
    assert.equal(comment.status, 201);
    assert.equal((await call('/articles/' + first.data.id + '/comments', 'manage')).data.length, 1);
    assert.equal((await call('/articles/' + first.data.id, 'manage')).status, 403);
    assert.equal((await call('/articles/' + first.data.id, 'manage', 'DELETE')).status, 204);
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM comments WHERE article_id=?').get(first.data.id)).n, 0);
    assert.deepEqual((await call(uploaded.data.path, null)).data, png);
    assert.equal((await call('/articles/' + second.data.id, 'owner')).status, 200);
    await db.prepare('UPDATE users SET verified_at=NULL WHERE id=?').run(ids.manage);
    assert.equal((await call('/management/articles', 'manage')).status, 403);
    await db.prepare('UPDATE users SET verified_at=?,banned=1 WHERE id=?').run('2026-01-01', ids.manage);
    assert.equal((await call('/management/articles', 'manage')).status, 403);
  });
});
