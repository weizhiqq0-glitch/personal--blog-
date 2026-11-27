// Reuses the environment's Playwright runtime; no frontend dependency is added.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { createServer } from 'vite';
const require = createRequire(import.meta.url);
const { createApp } = require('../../backend/app');
const { tokenHash } = require('../../backend/security');
const { validateImageData } = require('../../backend/image-validation');
const { png, jpeg, webp, makePng } = require('../../backend/test/image-fixtures');
const { chromium } = await import(process.env.BLOG_TEST_PLAYWRIGHT_MODULE || 'playwright');

test('浏览器图片处理与现有上传入口回归', async t => {
  const cleanup = [];
  t.after(async () => { for (const close of cleanup.reverse()) await close(); });
  const cacheRoot = resolve(tmpdir()), cacheDir = await mkdtemp(join(cacheRoot, 'mowu-stage3-'));
  cleanup.push(() => {
    if (dirname(resolve(cacheDir)) !== cacheRoot || !basename(cacheDir).startsWith('mowu-stage3-')) throw Error('测试缓存清理路径异常');
    return rm(cacheDir, { recursive: true, force: true });
  });
  const app = createApp({ dbPath: ':memory:', authLimit(req, res, next) { next(); } });
  const db = app.locals.db; cleanup.push(() => db.close()); await db.ready;
  await db.prepare('INSERT INTO users(username,password_hash,role,verified_at) VALUES (?,?,?,?)').run('图片测试站主', 'test-only', 'owner', '2026-01-01');
  await db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(tokenHash('isolated-image-browser'), 1, Date.now() + 3600000);
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  cleanup.push(() => new Promise(resolve => server.close(resolve)));
  const vite = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), cacheDir, mode: 'localpreview', logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, proxy: { '/api': { target: 'http://127.0.0.1:' + server.address().port } } } });
  await vite.listen(); cleanup.push(() => vite.close());
  const base = 'http://127.0.0.1:' + vite.httpServer.address().port;
  const browser = await chromium.launch({ headless: true, channel: process.env.BLOG_TEST_BROWSER_CHANNEL || 'msedge' }); cleanup.push(() => browser.close());
  const context = await browser.newContext({ reducedMotion: 'reduce' }); cleanup.push(() => context.close());
  await context.addInitScript(() => { sessionStorage.setItem('blog-token', 'isolated-image-browser'); localStorage.setItem('mowu-pet', 'off'); });
  await context.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
  const page = await context.newPage(); await page.goto(base); await page.waitForSelector('.layout:not([inert])');

  await t.test('PNG/JPEG/WebP可压缩为后端接受的正文及背景图片', async () => {
    for (const [bytes, mime] of [[png, 'image/png'], [jpeg, 'image/jpeg'], [webp, 'image/webp']]) {
      for (const maxDimension of [1600, 1920]) {
        const image = await page.evaluate(async ({ bytes, mime, maxDimension }) => {
          const { resizeImage } = await import('/src/resizeImage.js');
          return resizeImage(new File([Uint8Array.from(bytes)], 'test.' + mime.split('/')[1], { type: mime }), { maxDimension });
        }, { bytes: [...bytes], mime, maxDimension });
        assert.equal((await validateImageData(image)).mime, 'image/jpeg');
      }
    }
    // Actual content is authoritative, not a user-controlled filename or MIME.
    const image = await page.evaluate(async bytes => {
      const { resizeImage } = await import('/src/resizeImage.js');
      return resizeImage(new File([Uint8Array.from(bytes)], 'renamed.txt', { type: 'text/plain' }));
    }, [...png]);
    await validateImageData(image);
  });

  await t.test('合法JPEG的EXIF旋转信息不影响原始尺寸校验', async () => {
    const base64 = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 2; canvas.height = 3;
      canvas.getContext('2d').fillRect(0, 0, 2, 3);
      return canvas.toDataURL('image/jpeg').split(',')[1];
    });
    const source = Buffer.from(base64, 'base64');
    const tiff = Buffer.from('49492a0008000000010012010300010000000600000000000000', 'hex');
    const payload = Buffer.concat([Buffer.from('Exif\0\0'), tiff]);
    const header = Buffer.alloc(4); header[0] = 255; header[1] = 225; header.writeUInt16BE(payload.length + 2, 2);
    const oriented = Buffer.concat([source.subarray(0, 2), header, payload, source.subarray(2)]);
    const result = await validateImageData('data:image/jpeg;base64,' + oriented.toString('base64'));
    assert.equal(result.width, 2); assert.equal(result.height, 3);
  });

  await t.test('带透明通道的WebP保持兼容', async () => {
    const base64 = await page.evaluate(() => {
      const canvas = document.createElement('canvas'); canvas.width = 4; canvas.height = 3;
      const context = canvas.getContext('2d'); context.fillStyle = '#ff0000'; context.fillRect(1, 1, 2, 1);
      return canvas.toDataURL('image/webp').split(',')[1];
    });
    const result = await validateImageData('data:image/webp;base64,' + base64);
    assert.equal(result.width, 4); assert.equal(result.height, 3);
  });

  await t.test('伪造文件与超大分辨率在解码前被拒绝，尺寸限制不依赖MIME', async () => {
    for (const bytes of [png.subarray(0, 8), Buffer.from('<html>not a PNG</html>'), makePng({ width: 10000 }), makePng({ width: 5000, height: 5000 })]) {
      const result = await page.evaluate(async bytes => {
        const { openImageFile } = await import('/src/image-file.js');
        const original = window.createImageBitmap;
        let decodes = 0;
        window.createImageBitmap = (...args) => { decodes++; return original(...args); };
        try { await openImageFile(new File([Uint8Array.from(bytes)], 'fake.png', { type: 'image/png' })); return { accepted: true, decodes }; }
        catch (error) { return { accepted: false, decodes, message: error.message }; }
        finally { window.createImageBitmap = original; }
      }, [...bytes]);
      assert.equal(result.accepted, false); assert.equal(result.decodes, 0); assert.ok(result.message);
    }
    const result = await page.evaluate(async () => {
      const { openImageFile } = await import('/src/image-file.js');
      let reads = 0;
      try { await openImageFile({ size: 10 * 1024 * 1024 + 1, async arrayBuffer() { reads++; return new ArrayBuffer(0); } }); }
      catch (error) { return { reads, message: error.message }; }
    });
    assert.equal(result.reads, 0); assert.ok(result.message.includes('10MB'));
  });

  await t.test('损坏压缩数据在浏览器解码时明确报错', async () => {
    const result = await page.evaluate(async bytes => {
      const { openImageFile } = await import('/src/image-file.js');
      try { const bitmap = await openImageFile(new File([Uint8Array.from(bytes)], 'broken.png', { type: 'image/png' })); bitmap.close(); return ''; }
      catch (error) { return error.message; }
    }, [...makePng({ compressed: Buffer.from([1, 2, 3]) })]);
    assert.match(result, /损坏|解码/);
  });

  await t.test('现有头像入口：三种源格式可转换并上传静态PNG', async () => {
    await page.goto(base + '/#/settings'); await page.locator('.avatar-settings').waitFor();
    for (const [bytes, mime] of [[png, 'image/png'], [jpeg, 'image/jpeg'], [webp, 'image/webp']]) {
      await page.locator('.avatar-settings input[type=file]').setInputFiles({ name: 'avatar.' + mime.split('/')[1], mimeType: mime, buffer: bytes });
      await page.locator('.avatar-preview').waitFor();
      const response = page.waitForResponse(response => response.url().endsWith('/api/avatars/me') && response.request().method() === 'PUT');
      await page.getByRole('button', { name: '保存头像', exact: true }).click();
      assert.equal((await response).status(), 200);
      const stored = await db.prepare('SELECT png FROM account_avatars WHERE user_id=1').get();
      const avatar = await validateImageData('data:image/png;base64,' + stored.png, { avatar: true });
      assert.ok(avatar.width <= 256 && avatar.height <= 256);
    }
  });

  await t.test('现有背景入口及文章图片存储保持可用', async () => {
    await page.goto(base + '/#/admin/appearance');
    const input = page.locator('.settings-page input[type=file]'); await input.waitFor();
    const response = page.waitForResponse(response => response.url().endsWith('/api/management/appearance') && response.request().method() === 'PUT');
    await input.setInputFiles({ name: 'wallpaper.webp', mimeType: 'image/webp', buffer: webp });
    await page.getByRole('heading', { name: '待发布预览', exact: true }).waitFor();
    assert.equal(await db.prepare('SELECT * FROM site_appearance WHERE id=1').get(), undefined);
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: '确认发布背景', exact: true }).click();
    assert.equal((await response).status(), 200);
    const bg = await db.prepare('SELECT mime,payload FROM site_appearance WHERE id=1').get();
    await validateImageData('data:' + bg.mime + ';base64,' + bg.payload);
    const media = await page.evaluate(async bytes => {
      const { resizeImage } = await import('/src/resizeImage.js');
      const { api } = await import('/src/api.js');
      const image = await resizeImage(new File([Uint8Array.from(bytes)], 'article.png', { type: 'image/png' }));
      return api('/content-media', { method: 'POST', body: JSON.stringify({ purpose: 'article', image }) });
    }, [...png]);
    const stored = await db.prepare('SELECT mime,payload FROM content_media WHERE media_key=?').get(media.path.split('/').at(-1));
    await validateImageData('data:' + stored.mime + ';base64,' + stored.payload);
  });
});
