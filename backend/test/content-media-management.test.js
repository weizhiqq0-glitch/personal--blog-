const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { PGlite } = require('@electric-sql/pglite');
const { openDatabase } = require('../database');
const { createPostgresDatabase } = require('../postgres');
const { createApp } = require('../app');
const { tokenHash } = require('../security');
const { png, dataUrl } = require('./image-fixtures');

for (const engine of ['sqlite', 'postgres']) test(engine + '：图片资源引用与保守清理', async t => {
  const pg = engine === 'postgres' ? new PGlite() : null;
  const db = pg ? createPostgresDatabase({ async query(sql, values) { const result = await pg.query(sql, values); return { ...result, rowCount: result.affectedRows }; }, async end() { await pg.close(); } }) : openDatabase(':memory:');
  await db.ready;
  for (const [id, role] of ['owner', 'admin', 'user'].entries()) {
    await db.prepare('INSERT INTO users(username,password_hash,role,verified_at) VALUES (?,?,?,?)').run(role, 'test-only', role, '2026-01-01');
    await db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(tokenHash(role), id + 1, Date.now() + 3600000);
  }
  const server = createApp({ database: db, authLimit(req, res, next) { next(); } }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  async function call(path, role = 'owner', method = 'GET', body, headers = {}) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api' + path, { method, headers: { 'Content-Type': 'application/json', ...(role ? { Authorization: 'Bearer ' + role } : {}), ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, data: method === 'HEAD' ? null : (response.headers.get('content-type') || '').includes('json') ? await response.json() : await response.arrayBuffer() };
  }
  const upload = async purpose => {
    const result = await call('/content-media', 'owner', 'POST', { purpose, name: 'test.png', image: dataUrl(png) });
    assert.equal(result.status, 201);
    return result.data.path.split('/').at(-1);
  };
  const age = key => db.prepare('UPDATE content_media SET created_at=? WHERE media_key=?').run(Date.now() - 8 * 86400000, key);
  const remove = key => call('/content-media/management/' + key, 'owner', 'DELETE', { confirm: key });
  try {
    const shared = await upload('article'); await age(shared);
    assert.equal((await call('/content-media/' + shared, null)).status, 200);
    for (const role of ['owner', 'admin', 'user', null]) await t.test((role || 'guest') + '：列表与删除管理接口边界', async () => {
      const expected = role === 'owner' ? 200 : role ? 403 : 401;
      const inventory = await call('/content-media/management', role);
      assert.equal(inventory.status, expected);
      if (role === 'owner') assert.ok(inventory.data.items.some(item => item.id === shared));
      else {
        assert.deepEqual(Object.keys(inventory.data), ['error'], '拒绝响应不得包含库存元数据');
        const target = await upload('article'); await age(target);
        assert.equal((await call('/content-media/management/' + target, role, 'DELETE', { confirm: target })).status, expected);
        assert.ok(await db.prepare('SELECT media_key FROM content_media WHERE media_key=?').get(target));
      }
      assert.equal((await call('/content-media/management', role, 'HEAD')).status, expected);
      assert.equal((await call('/content-media/' + shared, role)).status, 200, '公开图片展示不能被管理列表权限影响');
    });
    await t.test('变体路径、伪造身份和其他接口不泄露库存', async () => {
      for (const role of ['admin', 'user', null]) {
        const expected = role ? 403 : 401;
        for (const path of ['/content-media/management/', '/content-media/Management', '/content-media/management?role=owner&permission=site.manage']) {
          assert.equal((await call(path, role, 'GET', undefined, { 'X-Role': 'owner', 'X-User-Role': 'owner', 'X-Owner-Device': '0'.repeat(64) })).status, expected);
        }
        for (const path of ['/content-media/%6danagement', '/content-media/management/' + shared, '/content-media/' + shared + '/management', '/management/content-media']) {
          const result = await call(path, role);
          assert.ok([401, 403, 404].includes(result.status), path + ': ' + result.status);
          assert.equal(JSON.stringify(result.data).includes('uploadedBy'), false);
        }
      }
      await db.prepare('UPDATE users SET permissions=? WHERE id=2').run(JSON.stringify(Object.fromEntries(Object.keys(require('../permissions').PERMISSIONS).map(key => [key, true]))));
      assert.equal((await call('/content-media/management', 'admin')).status, 403, '全部已有细粒度权限也不能替代owner身份');
      await db.prepare('UPDATE users SET permissions=? WHERE id=2').run('{}');
    });
    await t.test('未验证或封禁站主拒绝管理，同一会话降级立即生效', async () => {
      try {
        await db.prepare('UPDATE users SET verified_at=NULL WHERE id=1').run();
        assert.equal((await call('/content-media/management')).status, 403);
        assert.equal((await remove(shared)).status, 403);
        await db.prepare('UPDATE users SET verified_at=?,banned=1 WHERE id=1').run('2026-01-01');
        assert.equal((await call('/content-media/management')).status, 403);
        assert.equal((await remove(shared)).status, 403);
        await db.prepare("UPDATE users SET banned=0,role='admin' WHERE id=1").run();
        assert.equal((await call('/content-media/management')).status, 403);
        assert.equal((await remove(shared)).status, 403);
      } finally { await db.prepare("UPDATE users SET role='owner',verified_at=?,banned=0 WHERE id=1").run('2026-01-01'); }
      assert.equal((await call('/content-media/management')).status, 200);
    });
    const missing = shared.slice(0, -1) + (shared.endsWith('f') ? '0' : 'f');
    assert.equal((await remove(missing)).status, 409);
    const article = await call('/articles', 'owner', 'POST', { title: '图片文章', content: '![图](/api/content-media/' + shared + ')', tags: [] });
    assert.equal(article.status, 201);
    const board = await call('/content/photos', 'owner', 'POST', { title: '图片板块', content: '说明', url: '', image: '/api/content-media/' + shared });
    assert.equal(board.status, 201);
    const listed = await call('/content-media/management');
    assert.equal(listed.status, 200);
    assert.equal(listed.data.items.find(item => item.id === shared).references.articles, 1);
    assert.equal(listed.data.items.find(item => item.id === shared).references.sections, 1);
    assert.equal((await remove(shared)).status, 409);
    assert.equal((await call('/articles/' + article.data.id, 'owner', 'DELETE')).status, 204);
    assert.equal((await remove(shared)).status, 409);
    assert.equal((await call('/content-media/' + shared, null)).status, 200);
    assert.equal((await call('/content/photos/' + board.data.key, 'owner', 'DELETE')).status, 200);

    const fresh = await upload('site');
    assert.equal((await call('/content-media/management')).data.items.find(item => item.id === fresh).status, 'waiting');
    assert.equal((await remove(fresh)).status, 409);
    await age(fresh);
    assert.equal((await call('/content-media/management')).data.items.find(item => item.id === fresh).status, 'orphan');
    assert.equal((await call('/content-media/management/' + fresh, 'admin', 'DELETE', { confirm: fresh })).status, 403);
    assert.equal((await call('/content-media/management/' + fresh, 'owner', 'DELETE')).status, 400);
    assert.equal((await call('/content-media/' + fresh, null)).status, 200);
    assert.equal((await remove(fresh)).status, 200);
    assert.equal((await call('/content-media/' + fresh, null)).status, 404);
    assert.equal((await db.prepare('SELECT * FROM content_media_uploads WHERE media_key=?').get(fresh)), undefined);

    await db.prepare('INSERT INTO content_media(media_key,mime,payload,created_at) VALUES (?,?,?,?)').run('a'.repeat(32), 'image/png', png.toString('base64'), Date.now() - 9 * 86400000);
    assert.equal((await call('/content-media/management')).data.items.find(item => item.id === 'a'.repeat(32)).status, 'unknown');
    assert.equal((await remove('a'.repeat(32))).status, 409);
    assert.equal((await call('/avatars/me', 'owner', 'PUT', { image: dataUrl(png) })).status, 200);
    assert.equal((await call('/management/appearance', 'owner', 'PUT', { image: dataUrl(png) })).status, 200);
    const inventory = (await call('/content-media/management')).data.items;
    assert.ok(inventory.some(item => item.type === 'avatar' && item.status === 'used' && !item.canDelete));
    assert.ok(inventory.some(item => item.type === 'background' && item.status === 'used' && !item.canDelete));
    assert.equal((await call('/avatars/me', 'owner', 'PUT', { image: dataUrl(png) })).status, 200);
    assert.equal((await call('/management/appearance', 'owner', 'PUT', { image: dataUrl(png) })).status, 200);
    assert.equal((await call('/content-media/' + shared, null)).status, 200);
    assert.equal((await call('/avatars/me', 'owner', 'DELETE')).status, 200);
    assert.equal((await call('/management/appearance', 'owner', 'DELETE')).status, 200);
    assert.equal((await call('/content-media/' + shared, null)).status, 200);
    if (engine === 'sqlite') {
      db.exec("CREATE TRIGGER reject_media_delete BEFORE DELETE ON content_media BEGIN SELECT RAISE(ABORT, 'isolated failure'); END");
      assert.equal((await remove(shared)).status, 500);
      assert.equal((await call('/content-media/' + shared, null)).status, 200);
      assert.ok(await db.prepare('SELECT * FROM content_media_uploads WHERE media_key=?').get(shared));
      db.exec('DROP TRIGGER reject_media_delete');
    }
    assert.equal((await remove(shared)).status, 200);
    // Exercise simultaneous API calls for both reference-writing paths. PGlite
    // verifies PostgreSQL SQL/constraints, but is not a multi-session server.
    for (const kind of ['article', 'board']) for (const reverse of [false, true]) {
      const key = await upload('article'); await age(key);
      const write = () => kind === 'article'
        ? call('/articles', 'owner', 'POST', { title: '并发文章', content: '/api/content-media/' + key, tags: [] })
        : call('/content/photos', 'owner', 'POST', { title: '并发板块', content: '', url: '', image: '/api/content-media/' + key });
      const results = reverse ? await Promise.all([remove(key), write()]) : await Promise.all([write(), remove(key)]);
      const [saved, deleted] = reverse ? results.reverse() : results;
      assert.ok(saved.status === 201 || saved.status === 409, JSON.stringify(saved));
      assert.ok(deleted.status === 200 || deleted.status === 409, JSON.stringify(deleted));
      assert.notEqual(saved.status === 201, deleted.status === 200, '保存引用与删除图片不能同时成功');
      assert.equal((await call('/content-media/' + key, null)).status, saved.status === 201 ? 200 : 404);
    }
  } finally { await new Promise(resolve => server.close(resolve)); await db.close(); }
});
