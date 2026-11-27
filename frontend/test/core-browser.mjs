// Run with node --test test/core-browser.mjs. Reuses an installed Playwright
// runtime (BLOG_TEST_PLAYWRIGHT_MODULE) and Edge; adds no project dependency.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);
const { createApp } = require('../../backend/app');
const { openDatabase } = require('../../backend/database');
const { tokenHash } = require('../../backend/security');
const { chromium } = await import(process.env.BLOG_TEST_PLAYWRIGHT_MODULE || 'playwright');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

test('核心页面回归（隔离数据库、无线上请求）', async t => {
  const cleanup = [];
  t.after(async () => { for (const close of cleanup.reverse()) await close(); });
  const cacheRoot = resolve(tmpdir());
  const cacheDir = await mkdtemp(join(cacheRoot, 'mowu-stage2-'));
  cleanup.push(() => {
    if (dirname(resolve(cacheDir)) !== cacheRoot || !basename(cacheDir).startsWith('mowu-stage2-')) throw Error('测试缓存清理路径异常');
    return rm(cacheDir, { recursive: true, force: true });
  });
  const db = openDatabase(':memory:');
  cleanup.push(() => db.close());
  await db.prepare('INSERT INTO users(username,password_hash,role,verified_at,permissions) VALUES (?,?,?,?,?)')
    .run('测试用户', 'not-a-real-password', 'user', '2026-01-01', '{"comment.read":false}');
  await db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(tokenHash('browser-test-session'), 1, Date.now() + 3600000);
  for (const n of [1, 2]) await db.prepare('INSERT INTO articles(title,content,tags,author_id) VALUES (?,?,?,?)')
    .run('回归文章' + n, '仅正文可见标记' + n, '["test"]', 1);
  const server = createApp({ database: db, authLimit(req, res, next) { next(); } }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  cleanup.push(() => new Promise(resolve => server.close(resolve)));
  const vite = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), cacheDir, mode: 'localpreview', logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, proxy: { '/api': { target: 'http://127.0.0.1:' + server.address().port } } } });
  await vite.listen();
  cleanup.push(() => vite.close());
  const base = 'http://127.0.0.1:' + vite.httpServer.address().port;
  const browser = await chromium.launch({ headless: true, channel: process.env.BLOG_TEST_BROWSER_CHANNEL || 'msedge' });
  cleanup.push(() => browser.close());

  async function setup(intercept = async () => false) {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    cleanup.push(() => context.close());
    await context.addInitScript(() => {
      sessionStorage.setItem('blog-token', 'browser-test-session');
      localStorage.setItem('mowu-pet', 'off');
    });
    await context.route('**/*', async route => {
      if (!route.request().url().startsWith(base)) return route.abort();
      if (await intercept(route)) return;
      return route.continue();
    });
    const page = await context.newPage();
    await page.goto(base);
    await page.waitForSelector('.layout:not([inert])');
    return page;
  }
  async function waitText(page, text) { await page.getByText(text, { exact: true }).waitFor(); }
  async function absent(page, selector) {
    // Independent module requests may finish in either order. Wait for React
    // to apply the successful response before checking that its error cleared.
    await page.locator(selector).first().waitFor({ state: 'detached' });
    assert.equal(await page.locator(selector).count(), 0);
  }
  async function read(page) { await page.getByRole('button', { name: '阅读 →', exact: true }).first().click(); }
  const json = (route, status, data) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });

  await t.test('文章阅读允许、评论读取403：正文正常，评论错误独立且可重试', async () => {
    let allow = false;
    const page = await setup(async route => {
      if (allow && /\/articles\/\d+\/comments$/.test(route.request().url())) { await json(route, 200, []); return true; }
      return false;
    });
    await read(page);
    await page.locator('.article-body').waitFor();
    await page.getByText('评论读取失败：', { exact: false }).waitFor();
    assert.match(await page.locator('.article-body').innerText(), /仅正文可见标记/);
    await absent(page, '.comment-section .muted:has-text("还没有评论")');
    allow = true;
    await page.getByRole('button', { name: '重试评论', exact: true }).click();
    await waitText(page, '还没有评论，来分享第一个想法吧。');
    await absent(page, '.comment-section [role="alert"]');
    assert.match(await page.locator('.article-body').innerText(), /仅正文可见标记/);
  });

  await t.test('评论慢响应及500不阻塞正文，错误重试后清除', async () => {
    let fail = true;
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    const page = await setup(async route => {
      if (/\/articles\/\d+\/comments$/.test(route.request().url())) {
        if (fail) { await pending; await json(route, 500, { error: '评论测试故障' }); }
        else await json(route, 200, []);
        return true;
      }
      return false;
    });
    await read(page);
    await page.locator('.article-body').waitFor();
    await waitText(page, '正在加载评论…');
    release();
    await page.getByText('评论读取失败：评论测试故障', { exact: false }).waitFor();
    assert.match(await page.locator('.article-body').innerText(), /仅正文可见标记/);
    fail = false;
    await page.getByRole('button', { name: '重试评论', exact: true }).click();
    await waitText(page, '还没有评论，来分享第一个想法吧。');
    await absent(page, '.comment-section [role="alert"]');
  });

  await t.test('文章失败可重试，旧文章请求不能覆盖新文章', async () => {
    let failing = true;
    const page = await setup(async route => {
      if (/\/articles\/\d+$/.test(route.request().url()) && failing) { await json(route, 500, { error: '正文测试故障' }); return true; }
      return false;
    });
    await read(page);
    await page.getByText('文章正文：正文测试故障', { exact: false }).waitFor();
    failing = false;
    await page.getByRole('button', { name: '重试文章', exact: true }).click();
    await page.locator('.article-body').waitFor();
    await absent(page, '.notice:has-text("正文测试故障")');
    await page.getByRole('button', { name: '← 返回文章列表', exact: true }).click();
    // Simulate a transport that ignores cancellation, so the active guard is
    // exercised independently of the AbortController implementation.
    await page.evaluate(() => {
      const original = window.fetch;
      window.fetch = async (url, options) => {
        if (String(url).endsWith('/api/articles/2')) {
          await new Promise(resolve => setTimeout(resolve, 800));
          return new Response(JSON.stringify({ id: 2, title: '过时正文', author: '测试', tags: [], content: '过时正文不能显示', created_at: '2026-01-01' }), { headers: { 'Content-Type': 'application/json' } });
        }
        return original(url, options);
      };
    });
    await read(page); // newest first: article 2, intentionally slow
    await waitText(page, '正在加载文章正文…');
    await page.getByRole('button', { name: '阅读 →', exact: true }).nth(1).click();
    await page.locator('.article-body').getByText('仅正文可见标记1', { exact: true }).waitFor();
    await pause(1000);
    assert.equal(await page.locator('.article-body').innerText(), '仅正文可见标记1');
  });

  await t.test('搜索大小写/空格等价输入、连续输入、清空及错误重试', async () => {
    const page = await setup();
    await page.getByRole('link', { name: '搜索', exact: true }).first().click();
    await page.evaluate(() => {
      const original = window.fetch;
      window.searchCalls = [];
      window.searchFail = false;
      window.fetch = async (url, options) => {
        if (!String(url).includes('/api/search?')) return original(url, options);
        const q = new URL(String(url), location.href).searchParams.get('q');
        window.searchCalls.push(q);
        const fail = window.searchFail;
        await new Promise(resolve => setTimeout(resolve, q === 'slow' ? 1000 : 30));
        return new Response(JSON.stringify(fail ? { error: '搜索测试故障' } : { articles: [{ id: 10, title: '结果:' + q, summary: '' }], content: [] }),
          { status: fail ? 500 : 200, headers: { 'Content-Type': 'application/json' } });
      };
    });
    const input = page.locator('.site-search input');
    await input.fill('Test');
    await waitText(page, '结果:test');
    for (const value of ['TEST', ' TEST ', 'test  ']) {
      await input.fill(value);
      await pause(400);
      await waitText(page, '结果:test');
      await absent(page, '.site-search p:has-text("正在搜索")');
    }
    assert.deepEqual(await page.evaluate(() => window.searchCalls), ['test']);
    await input.fill('slow');
    await page.waitForFunction(() => window.searchCalls.includes('slow'));
    await input.fill('new');
    await waitText(page, '结果:new');
    await pause(1100);
    await absent(page, '.site-search-result:has-text("结果:slow")');
    await input.fill('one'); await input.fill('two'); await input.fill('three');
    await waitText(page, '结果:three');
    await input.fill('slow');
    await pause(400);
    await input.fill('   ');
    await pause(1100);
    await absent(page, '.site-search-result');
    await absent(page, '.site-search p:has-text("正在搜索")');
    await page.evaluate(() => { window.searchFail = true; });
    await input.fill('retry');
    await page.getByText('搜索测试故障', { exact: false }).waitFor();
    await page.evaluate(() => { window.searchFail = false; });
    await page.getByRole('button', { name: '重新搜索', exact: true }).click();
    await waitText(page, '结果:retry');
    await absent(page, '.site-search .notice');
  });

  await t.test('列表/统计/会话错误隔离与成功恢复，不污染搜索或登录弹窗', async () => {
    let listFail = true, statsFail = false, sessionFail = false;
    const page = await setup(async route => {
      const path = new URL(route.request().url()).pathname;
      const error = path === '/api/articles' && listFail ? '列表测试故障'
        : path === '/api/stats' && statsFail ? '统计测试故障'
          : path === '/api/auth/me' && sessionFail ? '会话测试故障' : '';
      if (error) { await json(route, 500, { error }); return true; }
      return false;
    });
    await page.getByText('文章列表：列表测试故障', { exact: false }).waitFor();
    listFail = false; statsFail = true;
    await page.getByRole('button', { name: '重新连接', exact: true }).click();
    await page.getByText('站点统计：统计测试故障', { exact: false }).waitFor();
    await absent(page, '.notice:has-text("列表测试故障")');
    await read(page);
    await page.locator('.article-body').waitFor();
    await page.getByRole('link', { name: '搜索', exact: true }).first().click();
    await page.locator('.site-search').waitFor();
    await absent(page, '.notice:has-text("统计测试故障")');
    statsFail = false; sessionFail = true;
    await page.getByRole('link', { name: '首页', exact: true }).first().click();
    await page.getByText('账号连接：会话测试故障', { exact: false }).waitFor();
    await absent(page, '.notice:has-text("统计测试故障")');
    sessionFail = false;
    await page.getByRole('button', { name: '重新连接账号', exact: true }).click();
    await page.waitForFunction(() => !document.body.textContent.includes('会话测试故障'));
    await page.getByRole('button', { name: '退出', exact: true }).click();
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await absent(page, '.notice:has-text("列表测试故障"), .notice:has-text("统计测试故障"), .notice:has-text("会话测试故障")');
  });
});
