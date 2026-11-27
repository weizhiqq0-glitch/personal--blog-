// Real HTTP/Edge regression: keep the Express port closed for the first render,
// start an isolated backend later, then exercise the homepage's real retry.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { once } from 'node:events';
import { createServer as reservePort } from 'node:net';
import { fileURLToPath } from 'node:url';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { createServer } from 'vite';
const require = createRequire(import.meta.url);
const { createApp } = require('../../backend/app');
const { chromium } = await import(process.env.BLOG_TEST_PLAYWRIGHT_MODULE || 'playwright');

test('本地首页：真实代理故障、后端启动及点击重试恢复', async t => {
  const cleanup = [];
  t.after(async () => { for (const close of cleanup.reverse()) await close(); });
  const cacheRoot = resolve(tmpdir()), cacheDir = await mkdtemp(join(cacheRoot, 'mowu-home-connectivity-'));
  cleanup.push(() => {
    if (dirname(resolve(cacheDir)) !== cacheRoot || !basename(cacheDir).startsWith('mowu-home-connectivity-')) throw Error('测试清理路径异常');
    return rm(cacheDir, { recursive: true, force: true });
  });
  const reservation = reservePort(); reservation.listen(0, '127.0.0.1'); await once(reservation, 'listening');
  const backendPort = reservation.address().port;
  await new Promise(resolve => reservation.close(resolve));
  const backend = 'http://127.0.0.1:' + backendPort;
  const previousTarget = process.env.BLOG_BACKEND_URL, previousOrigin = process.env.VITE_API_URL;
  let vite;
  try {
    process.env.BLOG_BACKEND_URL = backend;
    // The localpreview mode must ignore a deployed origin, just as the actual
    // local-preview runner does. No request may escape to this target.
    process.env.VITE_API_URL = 'https://must-not-contact.invalid';
    vite = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), cacheDir, mode: 'localpreview', logLevel: 'silent', server: { host: '127.0.0.1', port: 0 } });
  } finally {
    if (previousTarget === undefined) delete process.env.BLOG_BACKEND_URL; else process.env.BLOG_BACKEND_URL = previousTarget;
    if (previousOrigin === undefined) delete process.env.VITE_API_URL; else process.env.VITE_API_URL = previousOrigin;
  }
  cleanup.push(() => vite.close()); await vite.listen();
  const base = 'http://127.0.0.1:' + vite.httpServer.address().port;
  const app = createApp({ dbPath: ':memory:', origins: base, authLimit(req, res, next) { next(); } });
  const db = app.locals.db; cleanup.push(() => db.close()); await db.ready;
  await db.prepare('INSERT INTO users(username,password_hash,role,verified_at) VALUES (?,?,?,?)').run('隔离站主', 'test-only', 'owner', '2026-01-01');
  await db.prepare('INSERT INTO articles(title,content,author_id) VALUES (?,?,?)').run('真实本地数据库文章', '正文', 1);
  const browser = await chromium.launch({ headless: true, channel: process.env.BLOG_TEST_BROWSER_CHANNEL || 'msedge' }); cleanup.push(() => browser.close());
  const context = await browser.newContext({ reducedMotion: 'reduce' }); cleanup.push(() => context.close());
  await context.addInitScript(() => { localStorage.setItem('mowu-pet', 'off'); });
  const escapedApi = [];
  await context.route('**/*', route => {
    if (!route.request().url().startsWith(base)) {
      const url = new URL(route.request().url());
      // Host antivirus can inject its own script into HTTP pages. Block every
      // outbound request, and assert specifically that application API requests
      // never use an external backend (including the deliberately invalid one).
      if (url.pathname.startsWith('/api/') || url.hostname === 'must-not-contact.invalid') escapedApi.push(url.href);
      return route.abort();
    }
    return route.continue();
  });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base + '/#/');
  for (const module of ['文章列表', '站点统计']) await page.getByRole('alert').filter({ hasText: module + '：本地后端未启动或代理端口配置不正确' }).waitFor();
  assert.equal(await page.getByRole('button', { name: '重新连接', exact: true }).count(), 2);
  assert.equal(await page.getByText('故事，从这里开始', { exact: true }).count(), 0, '故障不能伪装为空文章列表');
  for (const path of ['/articles', '/stats']) {
    const response = await fetch(base + '/api' + path);
    assert.equal(response.status, 503);
    assert.match((await response.json()).error, /本地后端未启动/);
  }
  const server = app.listen(backendPort, '127.0.0.1'); await once(server, 'listening');
  cleanup.push(() => new Promise(resolve => server.close(resolve)));
  for (const prefix of [backend, base]) {
    const health = await fetch(prefix + '/api/health'); assert.equal(health.status, 200); assert.equal((await health.json()).ok, true);
    const articles = await fetch(prefix + '/api/articles'); assert.equal(articles.status, 200); assert.equal((await articles.json())[0].title, '真实本地数据库文章');
    const stats = await fetch(prefix + '/api/stats'); assert.equal(stats.status, 200); assert.equal((await stats.json()).articles, 1);
  }
  const preflight = await fetch(backend + '/api/articles', { method: 'OPTIONS', headers: { Origin: base, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization,x-visitor-token' } });
  assert.equal(preflight.status, 204); assert.equal(preflight.headers.get('access-control-allow-origin'), base);
  const articleResponse = page.waitForResponse(response => response.url() === base + '/api/articles' && response.status() === 200);
  const statsResponse = page.waitForResponse(response => response.url() === base + '/api/stats' && response.status() === 200);
  await page.getByRole('button', { name: '重新连接', exact: true }).first().click();
  await Promise.all([articleResponse, statsResponse]);
  await page.getByRole('heading', { name: '真实本地数据库文章', exact: true }).waitFor();
  await page.waitForFunction(() => ![...document.querySelectorAll('[role=alert]')].some(node => /文章列表：|站点统计：/.test(node.textContent)));
  assert.equal(await page.getByRole('button', { name: '重新连接', exact: true }).count(), 0);
  assert.deepEqual(escapedApi, []); assert.deepEqual(errors, []);
});
