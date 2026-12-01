const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { promisify } = require('node:util');
const execFile = promisify(require('node:child_process').execFile);
const { PGlite } = require('@electric-sql/pglite');
const { Miniflare, Response, convertV4MiniflareOptions } = require('miniflare');
const { createPostgresDatabase } = require('../postgres');
const { tokenHash } = require('../security');
const { png, jpeg, webp, dataUrl } = require('./image-fixtures');

test('正式Worker本地构建：WASM完整、真实入口图片上传与数据库约束可用', async () => {
  const root = path.resolve(__dirname, '..');
  const tempRoot = path.resolve(tmpdir()), folder = await fs.mkdtemp(path.join(tempRoot, 'mowu-worker-bundle-'));
  const pg = new PGlite(); const sqlErrors = []; let mf, batchRequests = 0;
  try {
    const output = path.join(folder, 'build');
    // This is the same dry-run as worker:check. It never deploys and uses no
    // production bindings, credentials or database. All generated files are temp.
    const wranglerPackage = require('wrangler/package.json');
    const wranglerBin = path.resolve(path.dirname(require.resolve('wrangler/package.json')), wranglerPackage.bin.wrangler);
    await execFile(process.execPath, [wranglerBin, 'deploy', '--dry-run', '--outdir', output], {
      cwd: root, env: { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_LOG_PATH: path.join(folder, 'wrangler.log') }, maxBuffer: 1024 * 1024,
    });
    const files = await fs.readdir(output);
    for (const [name, source] of [['mozjpeg_dec.wasm', '@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm'], ['webp_dec.wasm', '@jsquash/webp/codec/dec/webp_dec.wasm']]) {
      const artifact = files.find(file => file.endsWith(name));
      assert.ok(artifact, name + ' missing from Worker bundle');
      assert.deepEqual(await fs.readFile(path.join(output, artifact)), await fs.readFile(require.resolve(source)));
    }
    const db = createPostgresDatabase({ async query(sql, values) { const r = await pg.query(sql, values); return { ...r, rowCount: r.affectedRows }; }, async end() {} });
    await db.ready;
    // Match the release order: prepare isolated schema before the production
    // Worker, which deliberately refuses to run lock/backfill migrations itself.
    const prepared = require('../app').createApp({ database: db }).listen(0, '127.0.0.1');
    try {
      await new Promise(resolve => prepared.once('listening', resolve));
      const response = await fetch('http://127.0.0.1:' + prepared.address().port + '/api/health');
      assert.equal(response.status, 200, await response.text());
    } finally {
      prepared.closeAllConnections();
      await new Promise(resolve => prepared.close(resolve));
    }
    await pg.query(require('../registration').receiptTable);
    for (const [id, role] of ['owner', 'admin', 'user'].entries()) {
      await db.prepare('INSERT INTO users(username,password_hash,role,verified_at) VALUES (?,?,?,?)').run('bundle-' + role, 'test-only', role, '2026-01-01');
      await db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(tokenHash(role === 'owner' ? 'isolated-bundle-session' : 'isolated-bundle-' + role + '-session'), id + 1, Date.now() + 3600000);
    }
    const modules = [{ type: 'ESModule', path: path.join(output, 'worker.js'), contents: await fs.readFile(path.join(output, 'worker.js'), 'utf8') }];
    for (const file of files.filter(file => file.endsWith('.wasm'))) modules.push({ type: 'CompiledWasm', path: path.join(output, file), contents: await fs.readFile(path.join(output, file)) });
    mf = new Miniflare(convertV4MiniflareOptions({
      modules, modulesRoot: output, compatibilityDate: '2026-11-01', compatibilityFlags: ['nodejs_compat'],
      bindings: { DATABASE_URL: 'postgresql://test:test@ep-isolated.neon.tech/test', CORS_ORIGINS: 'https://blog-test.invalid' },
      // Exercise the bundled Neon HTTP path, but all SQL executes in isolated
      // embedded PostgreSQL. Reject every other outbound request.
      outboundService: async request => {
        assert.ok(['ep-isolated.neon.tech', 'api.neon.tech'].includes(new URL(request.url).hostname));
        const payload = await request.json();
        const encode = (query, r) => ({ command: query.trim().split(/\s/)[0].toUpperCase(), rowCount: r.affectedRows ?? r.rows.length,
          fields: r.fields, rows: r.rows.map(row => r.fields.map(field => row[field.name] == null ? null : String(row[field.name]))) });
        try {
          if (payload.queries) {
            assert.ok(Array.isArray(payload.queries) && payload.queries.length > 0);
            batchRequests++;
            const results = await pg.transaction(async tx => {
              const rows = [];
              for (const { query, params } of payload.queries) {
                assert.equal(typeof query, 'string');
                rows.push(encode(query, await tx.query(query, params)));
              }
              return rows;
            });
            return Response.json({ results });
          }
          assert.equal(typeof payload.query, 'string');
          return Response.json(encode(payload.query, await pg.query(payload.query, payload.params)));
        } catch (error) { sqlErrors.push({ message: error.message }); return Response.json({ message: error.message, code: error.code, constraint: error.constraint }, { status: 400 }); }
      },
    }));
    const call = (url, method = 'GET', body, role = 'owner') => mf.dispatchFetch('https://blog-test.invalid/api' + url, {
      method, headers: { ...(role ? { Authorization: 'Bearer ' + (role === 'owner' ? 'isolated-bundle-session' : 'isolated-bundle-' + role + '-session') } : {}), 'Content-Type': 'application/json', 'CF-Connecting-IP': '192.0.2.5' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const health = await call('/health');
    assert.equal(health.status, 200, JSON.stringify(sqlErrors));
    assert.ok(batchRequests > 0, 'Actual bundled Neon transaction protocol was not exercised');
    let key;
    for (const [bytes, mime] of [[png, 'image/png'], [jpeg, 'image/jpeg'], [webp, 'image/webp']]) {
      const response = await call('/content-media', 'POST', { purpose: 'article', image: dataUrl(bytes, mime) });
      assert.equal(response.status, 201, await response.clone().text());
      const { path: mediaPath } = await response.json(); key = mediaPath.split('/').at(-1);
      assert.deepEqual(Buffer.from(await (await call(mediaPath)).arrayBuffer()), bytes);
    }
    assert.equal((await call('/content-media', 'POST', { purpose: 'article', image: dataUrl(png.subarray(0, 8)) })).status, 400);
    await pg.query('UPDATE content_media SET created_at=$1 WHERE media_key=$2', [Date.now() - 8 * 86400000, key]);
    for (const role of ['owner', 'admin', 'user', null]) {
      const expected = role === 'owner' ? 200 : role ? 403 : 401;
      const inventory = await call('/content-media/management', 'GET', undefined, role);
      assert.equal(inventory.status, expected);
      const info = await inventory.json();
      if (role === 'owner') assert.ok(info.items.some(item => item.id === key));
      else {
        assert.deepEqual(Object.keys(info), ['error']);
        assert.equal((await call('/content-media/management/' + key, 'DELETE', { confirm: key }, role)).status, expected);
      }
      assert.equal((await call('/content-media/management', 'HEAD', undefined, role)).status, expected);
      assert.deepEqual(Buffer.from(await (await call('/content-media/' + key, 'GET', undefined, role)).arrayBuffer()), webp);
    }
    const adminUpload = await call('/content-media', 'POST', { purpose: 'article', image: dataUrl(png) }, 'admin');
    assert.equal(adminUpload.status, 201);
    assert.equal((await call('/content-media/management', 'GET', undefined, 'admin')).status, 403);
    assert.equal((await call('/content-media/management/' + key, 'DELETE', { confirm: key })).status, 200);
    assert.equal((await call('/articles', 'POST', { title: '迟到请求', content: '/api/content-media/' + key, tags: [] })).status, 409);
    // The deployed entry must preserve the same split as Express, including
    // admin overrides. These are isolated fixtures, never live accounts.
    const article = await call('/articles', 'POST', { title: 'Worker权限隔离', content: '管理读取正文', tags: [] });
    assert.equal(article.status, 201);
    const { id } = await article.json();
    for (const [read, manage] of [[true, false], [false, true], [true, true], [false, false]]) {
      await pg.query('UPDATE users SET permissions=$1 WHERE role=$2', [JSON.stringify({ 'article.read': read, 'article.manage': manage }), 'admin']);
      for (const url of ['/articles', '/articles/' + id]) assert.equal((await call(url, 'GET', undefined, 'admin')).status, read ? 200 : 403);
      for (const url of ['/management/articles', '/management/articles/' + id]) assert.equal((await call(url, 'GET', undefined, 'admin')).status, manage ? 200 : 403);
    }
    for (const role of ['user', null]) {
      assert.equal((await call('/management/articles', 'GET', undefined, role)).status, role ? 403 : 401);
      assert.equal((await call('/management/articles/' + id, 'GET', undefined, role)).status, role ? 403 : 401);
    }
    assert.equal((await call('/management/articles/' + id)).status, 200);
  } finally {
    await mf?.dispose(); await pg.close();
    if (path.dirname(folder) !== tempRoot || !path.basename(folder).startsWith('mowu-worker-bundle-')) throw Error('测试目录清理路径异常');
    await fs.rm(folder, { recursive: true, force: true });
  }
});
