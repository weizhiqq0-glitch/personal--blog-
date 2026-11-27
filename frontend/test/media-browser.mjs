// Uses the same external Playwright runtime + installed Edge as core-browser.mjs.
// BLOG_TEST_PLAYWRIGHT_MODULE can point to the desktop's bundled index.mjs.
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
const { png, dataUrl } = require('../../backend/test/image-fixtures');
const { chromium } = await import(process.env.BLOG_TEST_PLAYWRIGHT_MODULE || 'playwright');

test('图片资源页真实 Edge 回归（隔离数据库，无线上请求）', async t => {
  const cleanup = [];
  t.after(async () => { for (const close of cleanup.reverse()) await close(); });
  const cacheRoot = resolve(tmpdir()), cacheDir = await mkdtemp(join(cacheRoot, 'mowu-media-browser-'));
  cleanup.push(() => {
    if (dirname(resolve(cacheDir)) !== cacheRoot || !basename(cacheDir).startsWith('mowu-media-browser-')) throw Error('测试缓存清理路径异常');
    return rm(cacheDir, { recursive: true, force: true });
  });
  const app = createApp({ dbPath: ':memory:', authLimit(req, res, next) { next(); } });
  const db = app.locals.db; cleanup.push(() => db.close()); await db.ready;
  for (const [id, role] of ['owner', 'admin', 'user'].entries()) {
    await db.prepare('INSERT INTO users(username,password_hash,role,verified_at) VALUES (?,?,?,?)').run('资源测试' + role, 'test-only', role, '2026-01-01');
    await db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(tokenHash('media-browser-' + role), id + 1, Date.now() + 3600000);
  }
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  cleanup.push(() => new Promise(resolve => server.close(resolve)));
  const apiBase = 'http://127.0.0.1:' + server.address().port;
  async function call(path, method = 'GET', body, role = 'owner') {
    return fetch(apiBase + '/api' + path, { method, headers: { ...(role ? { Authorization: 'Bearer media-browser-' + role } : {}), 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  }
  async function upload(name, purpose, age = false) {
    const result = await call('/content-media', 'POST', { name, purpose, image: dataUrl(png) });
    assert.equal(result.status, 201);
    const { path } = await result.json(), key = path.split('/').at(-1);
    if (age) await db.prepare('UPDATE content_media SET created_at=? WHERE media_key=?').run(Date.now() - 8 * 86400000, key);
    return key;
  }
  const orphan = await upload('可删除.png', 'article', true);
  const used = await upload('引用中.png', 'article', true);
  const stale = await upload('列表过期.png', 'site', true);
  await upload('板块图.png', 'site');
  assert.equal((await call('/articles', 'POST', { title: '引用保护', content: '![图](/api/content-media/' + used + ')', tags: [] })).status, 201);
  assert.equal((await call('/avatars/me', 'PUT', { image: dataUrl(png) })).status, 200);
  assert.equal((await call('/management/appearance', 'PUT', { image: dataUrl(png) })).status, 200);
  const vite = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), cacheDir, mode: 'localpreview', logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, proxy: { '/api': { target: apiBase } } } });
  await vite.listen(); cleanup.push(() => vite.close());
  const base = 'http://127.0.0.1:' + vite.httpServer.address().port;
  const browser = await chromium.launch({ headless: true, channel: process.env.BLOG_TEST_BROWSER_CHANNEL || 'msedge' });
  cleanup.push(() => browser.close());
  const errors = [];
  async function pageFor(role) {
    const context = await browser.newContext({ reducedMotion: 'reduce' }); cleanup.push(() => context.close());
    await context.addInitScript(role => { if (role) sessionStorage.setItem('blog-token', 'media-browser-' + role); localStorage.setItem('mowu-pet', 'off'); }, role);
    await context.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
    await page.goto(base + '/#/admin/media');
    await page.locator('.admin-shell').waitFor();
    return page;
  }
  const page = await pageFor('owner');
  const row = name => page.getByRole('row').filter({ has: page.getByText(name, { exact: true }) });
  let deleteRequests = 0;
  page.on('request', req => { if (req.method() === 'DELETE' && req.url().includes('/content-media/management/')) deleteRequests++; });

  await t.test('列表、类型和真实图片预览加载', async () => {
    await row('可删除.png').waitFor();
    for (const type of ['文章', '板块', '头像', '背景']) assert.ok(await page.getByRole('cell', { name: type, exact: true }).count());
    await page.waitForFunction(() => [...document.querySelectorAll('.admin-table-wrap img')].every(img => img.complete && img.naturalWidth > 0));
    assert.match(await row('引用中.png').innerText(), /使用中/);
    assert.equal(await page.locator('.admin-sidebar a[href="#/admin/media"]').count(), 1);
    assert.equal((await call('/content-media/management')).status, 200);
  });
  await t.test('取消确认不发送删除请求', async () => {
    const dialog = new Promise(resolve => page.once('dialog', async value => { assert.equal(value.type(), 'confirm'); assert.match(value.message(), /不可恢复/); await value.dismiss(); resolve(); }));
    await row('可删除.png').getByRole('button', { name: '删除', exact: true }).click(); await dialog;
    assert.equal(deleteRequests, 0);
    assert.ok(await db.prepare('SELECT * FROM content_media WHERE media_key=?').get(orphan));
    assert.equal(await row('可删除.png').count(), 1);
  });
  await t.test('确认后删除成功并更新列表', async () => {
    page.once('dialog', dialog => dialog.accept());
    const response = page.waitForResponse(res => res.request().method() === 'DELETE' && res.url().endsWith(orphan));
    await row('可删除.png').getByRole('button', { name: '删除', exact: true }).click();
    assert.equal((await response).status(), 200);
    await row('可删除.png').waitFor({ state: 'detached' });
    assert.equal(deleteRequests, 1);
    assert.equal(await db.prepare('SELECT * FROM content_media WHERE media_key=?').get(orphan), undefined);
  });
  await t.test('引用图片无删除按钮，直接调用也受后端保护', async () => {
    assert.equal(await row('引用中.png').getByRole('button', { name: '删除', exact: true }).count(), 0);
    assert.equal((await call('/content-media/management/' + used, 'DELETE', { confirm: used })).status, 409);
    assert.ok(await db.prepare('SELECT * FROM content_media WHERE media_key=?').get(used));
  });
  await t.test('列表加载后新建引用，旧删除按钮无法误删', async () => {
    await db.prepare('INSERT INTO articles(title,content,author_id) VALUES (?,?,?)').run('迟到引用', '/api/content-media/' + stale, 1);
    page.once('dialog', dialog => dialog.accept());
    await row('列表过期.png').getByRole('button', { name: '删除', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: '图片仍在使用' }).waitFor();
    assert.ok(await db.prepare('SELECT * FROM content_media WHERE media_key=?').get(stale));
  });
  await t.test('删除先完成时，迟到文章保存被拒绝且不留下文章', async () => {
    const response = await call('/articles', 'POST', { title: '不应保存', content: '/api/content-media/' + orphan, tags: [] });
    assert.equal(response.status, 409);
    assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM articles WHERE title='不应保存'").get()).n, 0);
  });
  await t.test('管理员、普通用户、访客的菜单、直达页和直接API均受保护', async () => {
    for (const role of ['admin', 'user', null]) {
      const restricted = await pageFor(role);
      await restricted.getByText(/该页面不存在或当前账号没有权限|当前账号尚未验证，或没有后台管理权限|请先登录站主或管理员账号/).waitFor();
      assert.equal(await restricted.locator('.admin-sidebar a[href="#/admin/media"]').count(), 0);
      assert.equal(await restricted.getByRole('button', { name: '删除', exact: true }).count(), 0);
      assert.equal((await call('/content-media/management', 'GET', undefined, role)).status, role ? 403 : 401);
      assert.equal((await call('/content-media/management/' + used, 'DELETE', { confirm: used }, role)).status, role ? 403 : 401);
    }
  });
  await t.test('管理员不能读库存，仍可选择图片、上传并保存编辑文章和正常展示图片', async () => {
    const editor = await pageFor('admin');
    await editor.goto(base + '/#/admin/articles');
    await editor.getByRole('button', { name: '＋ 发布文章', exact: true }).click();
    await editor.getByLabel('标题', { exact: true }).fill('管理员媒体权限回归');
    await editor.getByLabel('正文', { exact: true }).fill('保留管理员文章编辑与本地图片选择');
    const uploaded = editor.waitForResponse(res => res.request().method() === 'POST' && res.url().endsWith('/api/content-media'));
    await editor.locator('.admin-editor input[type=file]').setInputFiles({ name: '管理员选择.png', mimeType: 'image/png', buffer: png });
    const response = await uploaded; assert.equal(response.status(), 201);
    const { path } = await response.json();
    await editor.waitForFunction(path => document.querySelector('.admin-editor textarea').value.includes('/api' + path), path);
    await editor.getByRole('button', { name: '保存并发布', exact: true }).click();
    const saved = editor.getByRole('row').filter({ hasText: '管理员媒体权限回归' }); await saved.waitFor();
    const detail = editor.waitForResponse(res => res.request().method() === 'GET' && /\/api\/management\/articles\/\d+$/.test(res.url()));
    await saved.getByRole('button', { name: '编辑', exact: true }).click();
    const detailResponse = await detail;
    assert.equal(detailResponse.status(), 200, await detailResponse.text());
    await editor.locator('.admin-editor').waitFor();
    assert.match(await editor.locator('.admin-editor textarea.editor').inputValue(), new RegExp(path));
    await editor.getByLabel('标题', { exact: true }).fill('管理员媒体权限回归已编辑');
    await editor.getByRole('button', { name: '保存并发布', exact: true }).click();
    await editor.getByRole('row').filter({ hasText: '管理员媒体权限回归已编辑' }).waitFor();
    assert.equal((await call('/content-media/management', 'GET', undefined, 'admin')).status, 403);
    for (const role of ['owner', 'admin', 'user', null]) {
      const image = await call(path, 'GET', undefined, role);
      assert.equal(image.status, 200);
      assert.match(image.headers.get('content-type'), /^image\/jpeg/);
    }
    await editor.goto(base + '/#/'); await editor.locator('.article-card').first().waitFor();
    await editor.locator('.article-card').filter({ hasText: '管理员媒体权限回归已编辑' }).getByRole('button', { name: '阅读 →', exact: true }).click();
    await editor.waitForFunction(() => [...document.querySelectorAll('.article-body img')].some(img => img.complete && img.naturalWidth > 0));
  });
  await t.test('手机宽度基本布局可用，表格内部滚动不撑开页面', async () => {
    await page.setViewportSize({ width: 390, height: 844 }); await page.reload();
    await row('引用中.png').waitFor();
    const layout = await page.evaluate(() => ({ viewport: innerWidth, page: document.documentElement.scrollWidth, tableWidth: document.querySelector('.admin-table-wrap').clientWidth, tableScroll: document.querySelector('.admin-table-wrap').scrollWidth }));
    assert.ok(layout.page <= layout.viewport + 1, JSON.stringify(layout));
    assert.ok(layout.tableWidth > 0 && layout.tableScroll >= layout.tableWidth);
    assert.equal(await page.getByRole('button', { name: '↻ 刷新列表', exact: true }).isVisible(), true);
  });
  assert.deepEqual(errors, []);
});
