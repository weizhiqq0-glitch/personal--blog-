// Local production-build benchmark. No production DB, external services or new dependencies.
// BLOG_TEST_PLAYWRIGHT_MODULE=<existing Playwright module> node scripts/performance-check.mjs baseline
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { once } from 'node:events';
import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';
const require = createRequire(import.meta.url);
const express = require('../../backend/node_modules/express');
const { createApp } = require('../../backend/app');
const { png } = require('../../backend/test/image-fixtures');
const { tokenHash } = require('../../backend/security');
const { chromium } = await import(process.env.BLOG_TEST_PLAYWRIGHT_MODULE || 'playwright');
const root = fileURLToPath(new URL('..', import.meta.url));
const label = process.argv[2] || 'check';
assert.match(label, /^[a-z0-9-]+$/);
execFileSync(process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), 'build'], {
  cwd: root, env: { ...process.env, VITE_API_URL: '.' }, stdio: 'pipe',
});
const assets = [];
for (const name of (await readdir(join(root, 'dist/assets'))).sort()) {
  const data = await readFile(join(root, 'dist/assets', name));
  assets.push({ name, bytes: data.length, gzip: gzipSync(data).length });
}
const app = createApp({ dbPath: ':memory:', authLimit(req, res, next) { next(); } });
const db = app.locals.db;
let server, browser;
try {
  await db.ready;
  await db.prepare('INSERT INTO users(username,password_hash,role,verified_at) VALUES (?,?,?,?)').run('性能测试站主', 'isolated-only', 'owner', '2026-01-01');
  await db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(tokenHash('performance-only'), 1, Date.now() + 3600000);
  await db.prepare('CREATE TABLE IF NOT EXISTS account_avatars(user_id INTEGER PRIMARY KEY REFERENCES users(id),png TEXT NOT NULL,updated_at BIGINT NOT NULL)').run();
  await db.prepare('INSERT INTO account_avatars VALUES (?,?,?)').run(1, png.toString('base64'), 1);
  for (let i = 0; i < 30; i++) await db.prepare('INSERT INTO articles(title,content,tags,author_id) VALUES (?,?,?,?)').run('性能基线文章' + i, '隔离数据库正文。'.repeat(200), '["性能"]', 1);
  const site = express();
  site.use(express.static(join(root, 'dist')));
  site.use(app);
  server = site.listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({ headless: true, channel: process.env.BLOG_TEST_BROWSER_CHANNEL || 'msedge' });
  const runs = [];
  const routes = [
    ['#/archive', '.archive-page'], ['#/search', '.site-search-page'],
    ['#/settings', '.settings-page'], ['#/members', '.members-page'],
    ['#/', '.hero-card'],
  ];
  for (const mobile of [false, true]) for (let iteration = 1; iteration <= 3; iteration++) {
    const context = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 960 }, isMobile: mobile, deviceScaleFactor: 1, reducedMotion: 'reduce' });
    try {
      await context.addInitScript(() => {
        sessionStorage.setItem('blog-token', 'performance-only');
        localStorage.setItem('mowu-pet', 'off');
        window.perfSamples = { lcp: 0, longTasks: [] };
        new PerformanceObserver(list => { for (const entry of list.getEntries()) window.perfSamples.lcp = entry.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
        new PerformanceObserver(list => { for (const entry of list.getEntries()) window.perfSamples.longTasks.push(entry.duration); }).observe({ type: 'longtask', buffered: true });
      });
      const page = await context.newPage(), errors = [], external = [], api = [], failed = [];
      page.on('pageerror', e => errors.push(e.message));
      page.on('request', req => { if (req.url().startsWith(base + '/api/')) api.push(new URL(req.url()).pathname); });
      page.on('response', res => { if (res.url().startsWith(base) && res.status() >= 400) failed.push({ url: new URL(res.url()).pathname, status: res.status() }); });
      await context.route('**/*', route => {
        if (!route.request().url().startsWith(base + '/')) { external.push(route.request().url()); return route.abort(); }
        return route.continue();
      });
      const cdp = await context.newCDPSession(page);
      await cdp.send('Performance.enable');
      await cdp.send('Network.enable');
      await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
      if (mobile) {
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
        await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 500000, uploadThroughput: 250000 });
      }
      await page.goto(base + '/#/');
      await page.getByRole('heading', { name: '性能基线文章29', exact: true }).waitFor();
      await page.locator('.account').waitFor();
      const homeReadyMs = await page.evaluate(() => performance.now());
      await page.waitForTimeout(700);
      const first = await page.evaluate(() => ({ ...window.perfSamples,
        fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null,
        resources: performance.getEntriesByType('resource').map(e => ({ path: new URL(e.name).pathname, type: e.initiatorType, bytes: e.encodedBodySize, duration: e.duration })),
        images: [...document.images].map(img => ({ src: new URL(img.src).pathname, loaded: img.complete && img.naturalWidth > 0, naturalWidth: img.naturalWidth, width: img.width, loading: img.loading })),
        overflow: document.documentElement.scrollWidth > innerWidth,
      }));
      const initialApi = [...api], switches = [];
      for (const [hash, selector] of routes) {
        const start = await page.evaluate(hash => { window.location.hash = hash; return performance.now(); }, hash);
        // data-selector fallback keeps this script usable across existing pages.
        if (hash === '#/search') await page.getByRole('heading', { name: '搜索小站', exact: true }).waitFor();
        else if (hash === '#/members') await page.getByRole('heading', { name: '站员', exact: true }).waitFor();
        else await page.locator(selector).first().waitFor();
        const ms = await page.evaluate(start => performance.now() - start, start);
        await page.waitForTimeout(300);
        switches.push({ route: hash, ms });
      }
      await page.getByLabel('搜索文章或标签', { exact: true }).fill('性能');
      const inputMs = await page.evaluate(() => new Promise(resolve => { const start = performance.now(); requestAnimationFrame(() => resolve(performance.now() - start)); }));
      const metrics = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]));
      runs.push({ mobile, iteration, homeReadyMs, ...first, initialApi, api, switches, inputFrameMs: inputMs, scriptSeconds: metrics.ScriptDuration, taskSeconds: metrics.TaskDuration, heapBytes: metrics.JSHeapUsedSize, errors, failed, external });
      assert.deepEqual(errors, []); assert.deepEqual(failed, []); assert.equal(first.overflow, false);
    } finally { await context.close(); }
  }
  // Keep the desktop default pet enabled: observe when its JS and model begin.
  const petContext = await browser.newContext({ reducedMotion: 'no-preference', viewport: { width: 1440, height: 960 } });
  let pet;
  try {
    const page = await petContext.newPage(), requests = [];
    await petContext.route('**/*', route => route.request().url().startsWith(base + '/') ? route.continue() : route.abort());
    page.on('request', req => requests.push({ url: req.url().replace(base, ''), ms: Date.now() }));
    const start = Date.now();
    await page.goto(base + '/#/');
    await page.waitForTimeout(4500);
    pet = { iframeCount: await page.locator('iframe.pet-frame').count(), requests: requests.map(r => ({ ...r, ms: r.ms - start })) };
  } finally { await petContext.close(); }
  const output = resolve(root, '../private/performance-stage6'); await mkdir(output, { recursive: true });
  await writeFile(join(output, label + '.json'), JSON.stringify({ label, timestamp: new Date().toISOString(), environment: 'Edge headless, production build, memory SQLite, local HTTP, external requests blocked; mobile CPU x4, 150ms / 4Mbps; pet off + reduced motion for paired runs, separate default-pet sample', assets, runs, pet }, null, 2));
  console.log(JSON.stringify({ label, assets, runs: runs.map(({ mobile, iteration, homeReadyMs, fcp, lcp, switches, initialApi, api, errors, failed }) => ({ mobile, iteration, homeReadyMs, fcp, lcp, switches, initialApi, apiCount: api.length, errors, failed })), pet }, null, 2));
} finally {
  await browser?.close();
  if (server) await new Promise(resolve => server.close(resolve));
  await db.close();
}
