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
const { chromium } = await import(process.env.BLOG_TEST_PLAYWRIGHT_MODULE || 'playwright');

test('性能回归：按需页面、请求数量、隐藏页与看板猫', async t => {
  const cleanup = [];
  t.after(async () => { for (const close of cleanup.reverse()) await close(); });
  const cacheRoot = resolve(tmpdir()), cacheDir = await mkdtemp(join(cacheRoot, 'mowu-stage6-'));
  cleanup.push(() => {
    if (dirname(resolve(cacheDir)) !== cacheRoot || !basename(cacheDir).startsWith('mowu-stage6-')) throw Error('测试缓存清理路径异常');
    return rm(cacheDir, { recursive: true, force: true });
  });
  const app = createApp({ dbPath: ':memory:', authLimit(req, res, next) { next(); } }), db = app.locals.db;
  cleanup.push(() => db.close()); await db.ready;
  await db.prepare('INSERT INTO users(username,password_hash,role,verified_at) VALUES (?,?,?,?)').run('隔离站主', 'test-only', 'owner', '2026-01-01');
  await db.prepare('INSERT INTO articles(title,content,author_id) VALUES (?,?,?)').run('性能回归文章', '正文', 1);
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  cleanup.push(() => new Promise(resolve => server.close(resolve)));
  const vite = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), cacheDir, mode: 'localpreview', logLevel: 'error', server: { host: '127.0.0.1', port: 0, proxy: { '/api': { target: 'http://127.0.0.1:' + server.address().port } } } });
  cleanup.push(() => vite.close()); await vite.listen();
  const base = 'http://127.0.0.1:' + vite.httpServer.address().port;
  const browser = await chromium.launch({ headless: true, channel: process.env.BLOG_TEST_BROWSER_CHANNEL || 'msedge' }); cleanup.push(() => browser.close());
  async function setup(options = {}, intercept = () => false) {
    const context = await browser.newContext({ reducedMotion: 'reduce', ...options }); cleanup.push(() => context.close());
    await context.addInitScript(() => { localStorage.setItem('mowu-pet', 'off'); });
    const requests = [];
    await context.route('**/*', async route => {
      if (!route.request().url().startsWith(base + '/')) return route.abort();
      requests.push(new URL(route.request().url()).pathname);
      if (await intercept(route)) return;
      return route.continue();
    });
    const page = await context.newPage();
    await page.goto(base + '/#/'); await page.getByRole('heading', { name: '性能回归文章', exact: true }).waitFor();
    return { page, requests, context };
  }
  await t.test('首页不下载后台、工具和动效页；切页不重复加载列表；返回首页刷新', async () => {
    const { page, requests } = await setup();
    assert.equal(requests.some(path => /\/(AdminDashboard|Toolbox|CursorExperience)\.jsx$/.test(path)), false);
    // Vite development StrictMode mounts effects twice (the first is cancelled).
    // Count from the settled initial mount, and require zero new list calls.
    const initialArticles = requests.filter(path => path === '/api/articles').length;
    const initialStats = requests.filter(path => path === '/api/stats').length;
    for (const [route, selector] of [['/archive', '.archive-page'], ['/search', '.site-search'], ['/settings', '.settings-page'], ['/members', '.members-page']]) {
      await page.evaluate(route => { location.hash = route; }, route); await page.locator(selector).waitFor();
    }
    assert.equal(requests.filter(path => path === '/api/articles').length, initialArticles);
    assert.equal(requests.filter(path => path === '/api/stats').length, initialStats);
    const refreshed = page.waitForResponse(r => r.url() === base + '/api/stats');
    await page.evaluate(() => { location.hash = '/'; }); await page.locator('.hero-card').waitFor();
    await refreshed;
    assert.equal(requests.filter(path => path === '/api/articles').length, initialArticles + 1);
    assert.equal(requests.filter(path => path === '/api/stats').length, initialStats + 1);
    assert.equal(requests.filter(path => path === '/src/UserSettings.jsx').length, 1);
    assert.equal(requests.some(path => path === '/src/AdminDashboard.jsx'), false);
  });
  await t.test('懒加载模块失败有恢复提示，首页和其他导航仍能使用', async () => {
    const { page } = await setup({}, async route => {
      if (new URL(route.request().url()).pathname === '/src/Toolbox.jsx') { await route.abort(); return true; }
      return false;
    });
    await page.evaluate(() => { location.hash = '/tools'; });
    await page.getByRole('alert').filter({ hasText: '页面资源加载失败' }).waitFor();
    await page.getByRole('button', { name: '重新加载页面', exact: true }).waitFor();
    await page.getByRole('link', { name: '首页', exact: true }).first().click();
    await page.getByRole('heading', { name: '性能回归文章', exact: true }).waitFor();
    assert.equal(await page.getByText('页面资源加载失败', { exact: false }).count(), 0);
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.locator('dialog[open]').waitFor();
  });
  await t.test('背景刷新不会因连续 focus 并发；隐藏页停止时钟，恢复立即更新', async () => {
    let release; const pending = new Promise(resolve => { release = resolve; });
    const { page, requests } = await setup({}, async route => {
      if (new URL(route.request().url()).pathname === '/api/appearance') { await pending; await route.continue(); return true; }
      return false;
    });
    const initial = requests.filter(path => path === '/api/appearance').length;
    assert.ok(initial > 0);
    await page.evaluate(() => { for (let i = 0; i < 10; i++) window.dispatchEvent(new Event('focus')); });
    assert.equal(requests.filter(path => path === '/api/appearance').length, initial);
    const refreshed = page.waitForResponse(r => r.url() === base + '/api/appearance'); release();
    await refreshed;
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, value: true }); document.dispatchEvent(new Event('visibilitychange')); });
    const time = await page.locator('.site-status > div').first().innerText();
    await page.waitForTimeout(1300);
    assert.equal(await page.locator('.site-status > div').first().innerText(), time);
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, value: false }); document.dispatchEvent(new Event('visibilitychange')); });
    await page.waitForFunction(time => document.querySelector('.site-status > div').innerText !== time, time);
  });
  await t.test('桌面默认看板猫等开场结束才下载；收起会移除 iframe', async () => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, reducedMotion: 'no-preference' }); cleanup.push(() => context.close());
    await context.route('**/*', route => route.request().url().startsWith(base + '/') ? route.continue() : route.abort());
    const page = await context.newPage(); await page.goto(base + '/#/');
    await page.getByRole('dialog', { name: '小站开场动画' }).waitFor();
    assert.equal(await page.locator('iframe.pet-frame').count(), 0);
    await page.getByRole('button', { name: '跳过动画 ↗' }).click();
    await page.locator('iframe.pet-frame').waitFor();
    await page.getByRole('button', { name: '收起看板猫 ×' }).click();
    assert.equal(await page.locator('iframe.pet-frame').count(), 0);
    await page.getByRole('button', { name: '唤醒看板猫 ✦' }).click();
    await page.locator('iframe.pet-frame').waitFor();
  });
  await t.test('手机默认不创建 Live2D，也不加载鼠标旋转页', async () => {
    const { page, requests } = await setup({ viewport: { width: 390, height: 844 }, isMobile: true });
    assert.equal(await page.locator('iframe.pet-frame').count(), 0);
    assert.equal(requests.some(path => path.includes('pet-frame.js') || path.includes('CursorExperience.jsx')), false);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  });
  await t.test('自动主题在06:00和18:00切换，手动主题不会被定时器覆盖', async () => {
    const { page } = await setup({ timezoneId: 'Asia/Shanghai' });
    await page.clock.install({ time: new Date('2026-11-07T05:59:58+08:00') });
    await page.clock.pauseAt(new Date('2026-11-07T05:59:59+08:00'));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForFunction(() => document.querySelector('main.page').classList.contains('dark'));
    await page.clock.runFor(1100);
    await page.waitForFunction(() => !document.querySelector('main.page').classList.contains('dark'));
    await page.clock.setSystemTime(new Date('2026-11-07T17:59:59+08:00'));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.clock.runFor(1100);
    await page.waitForFunction(() => document.querySelector('main.page').classList.contains('dark'));
    await page.getByLabel('主题模式', { exact: true }).selectOption('light');
    await page.clock.runFor(2000);
    assert.equal(await page.locator('main.page.dark').count(), 0);
    await page.getByLabel('主题模式', { exact: true }).selectOption('auto');
    await page.waitForFunction(() => document.querySelector('main.page').classList.contains('dark'));
  });
});
