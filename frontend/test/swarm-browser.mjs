// Uses the installed Playwright runtime and an isolated Vite server.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { createServer } from 'vite';

const { chromium } = await import(process.env.BLOG_TEST_PLAYWRIGHT_MODULE || 'playwright');
const fixture = {
  '/api/articles': [{ id: 1, title: '测试文章', summary: '供首页阅读验证', content: '正文仍然可读', tags: [], author: 'mowu', created_at: '2026-01-01', comment_count: 0 }],
  '/api/stats': { articles: 1, comments: 0, users: 1 },
  '/api/appearance': { kind: '', source: '' },
  '/api/articles/1': { id: 1, title: '测试文章', summary: '供首页阅读验证', content: '正文仍然可读', tags: [], author: 'mowu', created_at: '2026-01-01' },
  '/api/articles/1/comments': [],
  '/api/search?q=%E6%B5%8B%E8%AF%95': { articles: [{ id: 1, title: '测试文章', summary: '搜索仍然可用' }], content: [] },
};

test('Swarm 首页开场与原有交互', async t => {
  const cleanup = [];
  t.after(async () => { for (const close of cleanup.reverse()) await close(); });
  const tempRoot = resolve(tmpdir()), cacheDir = await mkdtemp(join(tempRoot, 'mowu-stage4-'));
  cleanup.push(() => {
    if (dirname(resolve(cacheDir)) !== tempRoot || !basename(cacheDir).startsWith('mowu-stage4-')) throw Error('临时目录异常');
    return rm(cacheDir, { recursive: true, force: true });
  });
  const vite = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), cacheDir, mode: 'localpreview', logLevel: 'error', server: { host: '127.0.0.1', port: 0 } });
  await vite.listen(); cleanup.push(() => vite.close());
  const base = 'http://127.0.0.1:' + vite.httpServer.address().port;
  const browser = await chromium.launch({ headless: true, channel: process.env.BLOG_TEST_BROWSER_CHANNEL || 'msedge' });
  cleanup.push(() => browser.close());

  async function open({ width = 1280, height = 800, reducedMotion = 'no-preference', failure = false } = {}) {
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion });
    cleanup.push(() => context.close());
    await context.addInitScript(failure => {
      localStorage.setItem('mowu-pet', 'off');
      if (failure) window.requestAnimationFrame = () => { throw Error('simulated animation failure'); };
    }, failure);
    await context.route('**/*', route => {
      const url = route.request().url();
      if (!url.startsWith(base)) return route.abort();
      const path = url.slice(base.length);
      if (path.startsWith('/api/')) return route.fulfill({ contentType: 'application/json', body: JSON.stringify(fixture[path] ?? { error: 'not found' }), status: path in fixture ? 200 : 404 });
      return route.continue();
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => { if (!failure) errors.push(error.message); });
    await page.goto(base);
    return { page, errors };
  }

  await t.test('桌面关键帧、自然结束与原有页面操作', async () => {
    const { page, errors } = await open();
    await page.locator('.swarm-intro').waitFor();
    assert.equal(await page.locator('.swarm-intro__cursor').count(), 6);
    await page.locator('.swarm-intro__media').waitFor({ state: 'visible' });
    assert.equal(await page.locator('.layout').getAttribute('inert'), '');
    await page.locator('.swarm-intro__hero h1').waitFor({ state: 'visible' });
    if (process.env.BLOG_SWARM_SCREENSHOT_DIR) {
      await page.waitForTimeout(1650);
      await page.screenshot({ path: join(process.env.BLOG_SWARM_SCREENSHOT_DIR, 'swarm-desktop.png') });
    }
    await page.locator('.swarm-intro').waitFor({ state: 'detached', timeout: 6000 });
    assert.equal(await page.locator('.layout').getAttribute('inert'), null);
    if (process.env.BLOG_SWARM_SCREENSHOT_DIR) await page.screenshot({ path: join(process.env.BLOG_SWARM_SCREENSHOT_DIR, 'swarm-home-desktop.png') });
    await page.getByRole('button', { name: '阅读 →', exact: true }).first().click();
    await page.getByText('正文仍然可读', { exact: true }).waitFor();
    await page.getByRole('link', { name: '搜索', exact: true }).first().click();
    await page.locator('.site-search input').fill('测试');
    await page.locator('.site-search-result').getByText('测试文章').waitFor();
    await page.getByRole('link', { name: '首页', exact: true }).first().click();
    await page.locator('.swarm-intro').waitFor({ state: 'detached' });
    assert.deepEqual(errors, []);
  });

  await t.test('手机开场可见，完成后不妨碍首页操作', async () => {
    const { page, errors } = await open({ width: 390, height: 844 });
    await page.locator('.swarm-intro__media').waitFor({ state: 'visible' });
    assert.equal(await page.locator('.swarm-intro__cursor:visible').count(), 4);
    if (process.env.BLOG_SWARM_SCREENSHOT_DIR) {
      await page.waitForTimeout(1650);
      await page.screenshot({ path: join(process.env.BLOG_SWARM_SCREENSHOT_DIR, 'swarm-mobile.png') });
    }
    await page.locator('.swarm-intro').waitFor({ state: 'detached', timeout: 6000 });
    if (process.env.BLOG_SWARM_SCREENSHOT_DIR) await page.screenshot({ path: join(process.env.BLOG_SWARM_SCREENSHOT_DIR, 'swarm-home-mobile.png') });
    await page.getByRole('button', { name: '阅读 →', exact: true }).first().click();
    await page.getByText('正文仍然可读', { exact: true }).waitFor();
    assert.deepEqual(errors, []);
  });

  await t.test('320px 小屏开场元素不超出视口', async () => {
    const { page, errors } = await open({ width: 320, height: 568 });
    await page.locator('.swarm-intro__media').waitFor({ state: 'visible' });
    const bounds = await page.locator('.swarm-intro__scene, .swarm-intro__nav, .swarm-intro__hero, .swarm-intro__media, .swarm-intro__stats, .swarm-intro__card').evaluateAll(nodes => nodes.map(node => { const rect = node.getBoundingClientRect(); return { left: rect.left, right: rect.right }; }));
    assert.ok(bounds.every(rect => rect.left >= 0 && rect.right <= 320), JSON.stringify(bounds));
    await page.locator('.swarm-intro').waitFor({ state: 'detached', timeout: 6000 });
    assert.deepEqual(errors, []);
  });

  await t.test('跳过立即解锁，刷新与路由切换不重播', async () => {
    const { page } = await open();
    await page.getByRole('button', { name: '跳过动画 ↗' }).click();
    await page.locator('.swarm-intro').waitFor({ state: 'detached', timeout: 1500 });
    assert.equal(await page.locator('.layout').getAttribute('inert'), null);
    await page.reload();
    assert.equal(await page.locator('.swarm-intro').count(), 0);
    await page.goto(base + '/#/archive');
    assert.equal(await page.locator('.swarm-intro').count(), 0);
    await page.goto(base + '/#/');
    assert.equal(await page.locator('.swarm-intro').count(), 0);
  });

  await t.test('减少动态效果直接进入首页', async () => {
    const { page } = await open({ reducedMotion: 'reduce' });
    assert.equal(await page.locator('.swarm-intro').count(), 0);
    assert.equal(await page.locator('.layout').getAttribute('inert'), null);
  });

  await t.test('动画异常自动解锁首页', async () => {
    const { page } = await open({ failure: true });
    await page.locator('.layout:not([inert])').waitFor({ timeout: 6000 });
    await page.getByRole('button', { name: '阅读 →', exact: true }).first().click();
    await page.getByText('正文仍然可读', { exact: true }).waitFor();
  });

  await t.test('隐藏标签页暂停光标与时钟，恢复后完成', async () => {
    const { page } = await open();
    await page.locator('.swarm-intro').waitFor();
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, value: true }); document.dispatchEvent(new Event('visibilitychange')); });
    assert.equal(await page.locator('.swarm-intro__cursor').first().evaluate(node => getComputedStyle(node).animationPlayState), 'paused');
    await page.waitForTimeout(450);
    assert.equal(await page.locator('.swarm-intro').count(), 1);
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, value: false }); document.dispatchEvent(new Event('visibilitychange')); });
    await page.locator('.swarm-intro').waitFor({ state: 'detached', timeout: 6000 });
  });
});
