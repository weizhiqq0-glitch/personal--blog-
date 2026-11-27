// Actual Express + isolated SQLite + Vite + installed Edge. No production requests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { mkdtemp, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { createServer } from 'vite';
const require = createRequire(import.meta.url);
const { createApp } = require('../../backend/app');
const { tokenHash } = require('../../backend/security');
const { png } = require('../../backend/test/image-fixtures');
const { chromium } = await import(process.env.BLOG_TEST_PLAYWRIGHT_MODULE || 'playwright');

test('阶段15真实Edge：权限组合、管理读取隔离、编辑发布与图片评论回归', async t => {
  const cleanup = [];
  t.after(async () => { for (const close of cleanup.reverse()) await close(); });
  const cacheRoot = resolve(tmpdir()), cacheDir = await mkdtemp(join(cacheRoot, 'mowu-article-permissions-'));
  cleanup.push(() => {
    if (dirname(resolve(cacheDir)) !== cacheRoot || !basename(cacheDir).startsWith('mowu-article-permissions-')) throw Error('测试缓存路径异常');
    return rm(cacheDir, { recursive: true, force: true });
  });
  const app = createApp({ dbPath: ':memory:', authLimit(req, res, next) { next(); } }), db = app.locals.db;
  cleanup.push(() => db.close()); await db.ready;
  const fixtures = [
    ['owner', 'owner', true, true], ['read', 'admin', true, false],
    ['manage', 'admin', false, true], ['both', 'admin', true, true], ['neither', 'admin', false, false],
    ['user-read', 'user', true, true], ['user-denied', 'user', false, true], ['guest', null, true, false],
  ];
  for (const [name, role, read, manage] of fixtures.filter(([, role]) => role)) {
    const result = await db.prepare('INSERT INTO users(username,password_hash,role,verified_at,permissions) VALUES (?,?,?,?,?)')
      .run('组合-' + name, 'isolated-only', role, '2026-01-01', JSON.stringify({ 'article.read': read, 'article.manage': manage, 'site.manage': false }));
    await db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(tokenHash('browser-article-' + name), Number(result.lastInsertRowid), Date.now() + 3600000);
  }
  await db.prepare('INSERT INTO articles(title,content,tags,author_id) VALUES (?,?,?,?)').run('权限组合阅读文章', '正文可读标记', '["回归"]', 1);
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  cleanup.push(() => new Promise(resolve => server.close(resolve)));
  const vite = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), cacheDir, mode: 'localpreview', logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, proxy: { '/api': { target: 'http://127.0.0.1:' + server.address().port } } } });
  await vite.listen(); cleanup.push(() => vite.close());
  const base = 'http://127.0.0.1:' + vite.httpServer.address().port;
  const browser = await chromium.launch({ headless: true, channel: process.env.BLOG_TEST_BROWSER_CHANNEL || 'msedge' });
  cleanup.push(() => browser.close());
  const errors = [];
  const share = process.env.BLOG_STAGE15_SHARE;
  if (share) await mkdir(share, { recursive: true });
  async function capture(page, name) { if (share) await page.screenshot({ path: join(share, name + '.png'), fullPage: true }); }
  async function open(name, visitor = '') {
    const context = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1440, height: 960 } });
    cleanup.push(() => context.close());
    await context.addInitScript(({ name, visitor }) => {
      localStorage.setItem('mowu-pet', 'off');
      if (name !== 'guest') sessionStorage.setItem('blog-token', 'browser-article-' + name);
      if (visitor) localStorage.setItem('blog-visitor', visitor);
    }, { name, visitor });
    await context.route('**/*', route => route.request().url().startsWith(base + '/') ? route.continue() : route.abort());
    const page = await context.newPage(); page.setDefaultTimeout(12000);
    page.on('pageerror', error => errors.push(error.message));
    return page;
  }
  async function request(page, path, method = 'GET', body) {
    return page.evaluate(async ({ path, method, body }) => {
      const token = sessionStorage.getItem('blog-token');
      const res = await fetch('/api' + path, { method, headers: { 'Content-Type': 'application/json', 'X-Visitor-Token': localStorage.getItem('blog-visitor'), ...(token ? { Authorization: 'Bearer ' + token } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
      return { status: res.status, data: res.status === 204 ? null : await res.json() };
    }, { path, method, body });
  }
  for (const [name, role, read, manage] of fixtures) await t.test(name + '：菜单、直达后台、前台详情与直接API', async () => {
    const page = await open(name), canManage = role === 'owner' || (role === 'admin' && manage), denied = role ? 403 : 401;
    await page.goto(base + '/#/admin/articles');
    if (role) await page.waitForFunction(name => document.querySelector('.admin-header-user')?.textContent.includes('组合-' + name), name);
    if (canManage) await page.locator('.admin-table-wrap').getByText('权限组合阅读文章', { exact: true }).waitFor();
    else await page.getByText(role === 'admin' ? '该页面不存在或当前账号没有权限。' : role ? '当前账号尚未验证，或没有后台管理权限。' : '请先登录站主或管理员账号。', { exact: true }).waitFor();
    assert.equal(await page.locator('.admin-sidebar a[href="#/admin/articles"]').count(), canManage ? 1 : 0);
    assert.equal(await page.locator('.admin-table-wrap').count(), canManage ? 1 : 0);
    for (const path of ['/management/articles', '/management/articles/1']) assert.equal((await request(page, path)).status, canManage ? 200 : denied);
    if (['read', 'manage'].includes(name)) await capture(page, name + '-admin');
    await page.goto(base + '/#/');
    if (read) {
      await page.getByRole('button', { name: '阅读 →', exact: true }).first().click();
      await page.locator('.article-body').getByText('正文可读标记', { exact: true }).waitFor();
    } else await page.getByRole('alert').filter({ hasText: '文章列表' }).waitFor();
    for (const path of ['/articles', '/articles/1']) assert.equal((await request(page, path)).status, read ? 200 : 403);
    if (!canManage) for (const [path, method, body] of [['/articles', 'POST', { title: '越权', content: '禁止', tags: [] }], ['/articles/1', 'PUT', { title: '越权', content: '禁止', tags: [] }], ['/articles/1', 'DELETE']]) assert.equal((await request(page, path, method, body)).status, denied);
    if (['read', 'manage'].includes(name)) await capture(page, name + '-front');
  });
  await t.test('manage-only：未保存草稿取消、选图上传、创建编辑发布、确认删除与重新加载', async () => {
    const page = await open('manage'); await page.goto(base + '/#/admin/articles');
    await page.locator('.admin-table-wrap').waitFor();
    await page.getByRole('button', { name: '＋ 发布文章', exact: true }).click();
    await page.getByLabel('标题', { exact: true }).fill('取消的未保存草稿');
    await page.getByRole('button', { name: '取消', exact: true }).click();
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM articles').get()).n, 1);
    await page.getByRole('button', { name: '＋ 发布文章', exact: true }).click();
    await page.getByLabel('标题', { exact: true }).fill('仅管理权限发布');
    await page.locator('.admin-editor textarea.editor').fill('仅管理正文');
    const uploaded = page.waitForResponse(res => res.request().method() === 'POST' && res.url().endsWith('/api/content-media'));
    await page.locator('.admin-editor input[type=file]').setInputFiles({ name: '权限回归.png', mimeType: 'image/png', buffer: png });
    const response = await uploaded; assert.equal(response.status(), 201); const { path } = await response.json();
    await page.waitForFunction(path => document.querySelector('.admin-editor textarea').value.includes('/api' + path), path);
    await page.getByRole('button', { name: '保存并发布', exact: true }).click();
    const saved = page.getByRole('row').filter({ hasText: '仅管理权限发布' }); await saved.waitFor();
    await page.reload(); await saved.waitFor();
    await saved.getByRole('button', { name: '编辑', exact: true }).click();
    await page.locator('.admin-editor').waitFor();
    assert.match(await page.locator('.admin-editor textarea.editor').inputValue(), /content-media/);
    await page.getByLabel('标题', { exact: true }).fill('仅管理权限已编辑');
    await page.getByRole('button', { name: '保存并发布', exact: true }).click();
    const updated = page.getByRole('row').filter({ hasText: '仅管理权限已编辑' }); await updated.waitFor();
    assert.equal((await request(page, '/articles')).status, 403);
    assert.equal((await request(page, '/content-media/management')).status, 403);
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await capture(page, 'manage-only-mobile');
    page.once('dialog', dialog => dialog.dismiss());
    await updated.getByRole('button', { name: '删除', exact: true }).click(); assert.equal(await updated.count(), 1);
    page.once('dialog', dialog => dialog.accept());
    await updated.getByRole('button', { name: '删除', exact: true }).click(); await updated.waitFor({ state: 'detached' });
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM articles').get()).n, 1);
  });
  await t.test('现有访客封禁策略在真实页面显示拒绝而不是假成功', async () => {
    const visitor = 'c'.repeat(64), now = Date.now();
    await db.prepare('INSERT INTO visitors(key,first_seen,last_seen,banned,ban_reason) VALUES (?,?,?,?,?)').run(tokenHash(visitor), now, now, 1, '隔离测试');
    const page = await open('guest', visitor); await page.goto(base + '/#/');
    await page.getByRole('alert').filter({ hasText: '文章列表' }).waitFor();
    assert.match(await page.getByRole('alert').filter({ hasText: '文章列表' }).innerText(), /访客.*限制/);
    assert.equal((await request(page, '/articles/1')).status, 403);
    assert.equal((await request(page, '/management/articles')).status, 403);
  });
  assert.deepEqual(errors, [], '没有浏览器未处理异常');
});
