const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { readFile } = require('node:fs/promises');
const { pathToFileURL } = require('node:url');
const { PGlite } = require('@electric-sql/pglite');
const { createApp } = require('../app');
const { createPostgresDatabase } = require('../postgres');
const { tokenHash } = require('../security');
const { validateImageData } = require('../image-validation');
const { chunk, makePng, png, jpeg, webp, dataUrl } = require('./image-fixtures');

test('真实 PNG/JPEG/WebP 文件均通过结构和解码校验', async () => {
  for (const [bytes, mime] of [[png, 'image/png'], [jpeg, 'image/jpeg'], [webp, 'image/webp']]) {
    const image = await validateImageData(dataUrl(bytes, mime));
    assert.equal(image.mime, mime); assert.deepEqual(image.bytes, bytes); assert.ok(image.width && image.height);
  }
  await validateImageData(dataUrl(png), { avatar: true });
});

test('渐进式 JPEG 保持兼容', async () => {
  const { default: encode, init } = await import(pathToFileURL(require.resolve('@jsquash/jpeg/encode.js')).href);
  const module = await WebAssembly.compile(await readFile(require.resolve('@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm')));
  await init(module);
  const bytes = Buffer.from(await encode({ width: 3, height: 2, data: new Uint8Array(3 * 2 * 4).fill(255) }, { progressive: true }));
  const image = await validateImageData(dataUrl(bytes, 'image/jpeg'));
  assert.equal(image.width, 3); assert.equal(image.height, 2);
});
test('PNG 位深、调色板与 Adam7 静态图片保持兼容', async () => {
  for (const bytes of [
    makePng({ depth: 1, color: 0, raw: Buffer.from([0, 0]) }),
    makePng({ depth: 8, color: 3, raw: Buffer.from([0, 0]), before: [chunk('PLTE', Buffer.from([80, 130, 100]))] }),
    makePng({ depth: 16, color: 6, raw: Buffer.alloc(9) }),
    makePng({ interlace: 1 }),
  ]) assert.equal((await validateImageData(dataUrl(bytes))).width, 1);
});
function invalidImages() {
  const crcDamaged = Buffer.from(png); crcDamaged[45] ^= 1;
  const hugeJpeg = Buffer.from(jpeg), sof = hugeJpeg.indexOf(Buffer.from([255, 192])); hugeJpeg.writeUInt16BE(10000, sof + 5);
  const hugeWebp = Buffer.from(webp); hugeWebp.writeUInt16LE(10000, 26);
  const shortJpeg = Buffer.concat([jpeg.subarray(0, jpeg.indexOf(Buffer.from([255, 218])) + 14), Buffer.from([0, 255, 217])]);
  const badWebpStream = Buffer.from(webp.subarray(0, -10));
  // Repair the RIFF/chunk lengths after truncating the compressed stream. Its
  // complete frame header still passes inspection; the decoder must reject it.
  badWebpStream.writeUInt32LE(badWebpStream.length - 20, 16);
  badWebpStream.writeUInt32LE(badWebpStream.length - 8, 4);
  const fakeLossless = Buffer.from('5249464612000000574542505650384c060000002f0000000000', 'hex');
  return [
    ['只有8字节PNG头', dataUrl(png.subarray(0, 8))],
    ['PNG分块CRC损坏', dataUrl(crcDamaged)],
    ['PNG压缩流损坏但CRC正确', dataUrl(makePng({ compressed: Buffer.from([1, 2, 3, 4]) }))],
    ['PNG解压尺寸不符', dataUrl(makePng({ raw: Buffer.alloc(32) }))],
    ['PNG非法行过滤器', dataUrl(makePng({ raw: Buffer.from([5, 0, 0, 0, 0]) }))],
    ['PNG截断', dataUrl(png.subarray(0, -3))],
    ['JPEG截断', dataUrl(jpeg.subarray(0, -2), 'image/jpeg')],
    ['JPEG扫描数据损坏', dataUrl(shortJpeg, 'image/jpeg')],
    ['WebP截断', dataUrl(webp.subarray(0, -1), 'image/webp')],
    ['WebP压缩数据损坏', dataUrl(badWebpStream, 'image/webp')],
    ['伪造WebP无有效压缩流', dataUrl(fakeLossless, 'image/webp')],
    ['非图片伪装成PNG', dataUrl(Buffer.from('<html>not an image</html>'))],
    ['MIME与字节不符', dataUrl(jpeg, 'image/png')],
    ['PNG尺寸超限', dataUrl(makePng({ width: 10000 }))],
    ['PNG总像素超限', dataUrl(makePng({ width: 3000, height: 3000 }))],
    ['JPEG尺寸超限', dataUrl(hugeJpeg, 'image/jpeg')],
    ['WebP尺寸超限', dataUrl(hugeWebp, 'image/webp')],
    ['超512KB', dataUrl(Buffer.alloc(512 * 1024 + 1))],
    ['尾随数据', dataUrl(Buffer.concat([png, Buffer.from('<script>')]))],
  ];
}
for (const [name, image] of invalidImages()) test('拒绝：' + name, async () => {
  await assert.rejects(validateImageData(image), error => error.name === 'ImageValidationError' && !!error.message);
});
test('头像保留256像素/96KB/静态PNG限制', async () => {
  for (const image of [dataUrl(makePng({ width: 257 })), dataUrl(Buffer.alloc(96 * 1024 + 1)), dataUrl(jpeg, 'image/jpeg')])
    await assert.rejects(validateImageData(image, { avatar: true }));
});

for (const engine of ['sqlite', 'postgres']) test(engine + '：上传失败无新记录，替换失败保留原头像/背景，原图片可读取', async () => {
  const pg = engine === 'postgres' ? new PGlite() : null;
  const database = pg ? createPostgresDatabase({ async query(sql, values) { const r = await pg.query(sql, values); return { ...r, rowCount: r.affectedRows }; }, async end() { await pg.close(); } }) : undefined;
  const app = createApp({ dbPath: ':memory:', ...(database ? { database } : {}), authLimit(req, res, next) { next(); } });
  const db = app.locals.db; await db.ready;
  await db.prepare('INSERT INTO users(username,password_hash,role,verified_at) VALUES (?,?,?,?)').run('owner', 'test-only', 'owner', '2026-01-01');
  await db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(tokenHash('isolated-image-session'), 1, Date.now() + 3600000);
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  async function call(path, method = 'GET', body) {
    return fetch('http://127.0.0.1:' + server.address().port + '/api' + path, { method, headers: { Authorization: 'Bearer isolated-image-session', 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  }
  try {
    assert.equal((await call('/avatars/me', 'PUT', { image: dataUrl(png) })).status, 200);
    const oldAvatar = await db.prepare('SELECT * FROM account_avatars').get();
    assert.equal((await call('/management/appearance', 'PUT', { image: dataUrl(png) })).status, 200);
    const oldBackground = await db.prepare('SELECT * FROM site_appearance').get();
    for (const [bytes, mime] of [[png, 'image/png'], [jpeg, 'image/jpeg'], [webp, 'image/webp']]) {
      const response = await call('/content-media', 'POST', { purpose: 'article', image: dataUrl(bytes, mime) }); assert.equal(response.status, 201);
      const { path } = await response.json();
      assert.deepEqual(Buffer.from(await (await call(path)).arrayBuffer()), bytes);
      assert.equal((await call('/management/appearance', 'PUT', { image: dataUrl(bytes, mime) })).status, 200);
    }
    // Restore the original legitimate background before testing failed replaces.
    await call('/management/appearance', 'PUT', { image: dataUrl(png) });
    const backgroundBefore = await db.prepare('SELECT * FROM site_appearance').get();
    const count = (await db.prepare('SELECT COUNT(*) AS n FROM content_media').get()).n;
    for (const [, image] of invalidImages()) {
      for (const [path, method] of [['/content-media', 'POST'], ['/management/appearance', 'PUT'], ['/avatars/me', 'PUT']]) {
        const response = await call(path, method, { image }); assert.ok([400, 413].includes(response.status), path + ':' + response.status);
        assert.ok((await response.json()).error);
      }
    }
    // A bad upload cannot silently fall back to a supplied remote background.
    assert.equal((await call('/management/appearance', 'PUT', { image: dataUrl(png.subarray(0, 8)), kind: 'image', url: 'https://example.com/good.png' })).status, 400);
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM content_media').get()).n, count);
    assert.deepEqual(await db.prepare('SELECT * FROM account_avatars').get(), oldAvatar);
    assert.deepEqual(await db.prepare('SELECT * FROM site_appearance').get(), backgroundBefore);
    assert.deepEqual(Buffer.from(await (await call('/avatars/1')).arrayBuffer()), png);
    assert.deepEqual(Buffer.from(await (await call('/appearance/media')).arrayBuffer()), png);
    assert.equal(oldBackground.payload, png.toString('base64'));
  } finally { await new Promise(resolve => server.close(resolve)); await db.close(); }
});
