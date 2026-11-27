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
const { hashPassword, tokenHash } = require('../../backend/security');
const { chromium } = await import(process.env.BLOG_TEST_PLAYWRIGHT_MODULE || 'playwright');

test('结构整理回归：真实账号、路由、文章评论与后台组件生命周期', async t => {
  const cleanup = [];
  t.after(async () => { for (const close of cleanup.reverse()) await close(); });
  const cacheRoot = resolve(tmpdir()), cacheDir = await mkdtemp(join(cacheRoot, 'mowu-stage7-'));
  cleanup.push(() => {
    if (dirname(resolve(cacheDir)) !== cacheRoot || !basename(cacheDir).startsWith('mowu-stage7-')) throw Error('测试缓存路径异常');
    return rm(cacheDir, { recursive: true, force: true });
  });
  const sent = new Map(), password = 'Stage7Pass';
  const app = createApp({ dbPath: ':memory:', emailSender: { available: true, async send({ to, code }) { sent.set(to, code); } }, authLimit(req, res, next) { next(); } }), db = app.locals.db;
  cleanup.push(() => db.close()); await db.ready;
  await require('../../backend/mail-budget').createMailBudget(db).calibrate(200, new Date(Date.now() + 86400000).toISOString());
  for (const [i, role] of ['owner', 'admin'].entries()) {
    await db.prepare('INSERT INTO users(username,password_hash,role,verified_at) VALUES (?,?,?,?)').run('结构' + role, await hashPassword(password), role, '2026-01-01');
    await db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(tokenHash('stage7-' + role), i + 1, Date.now() + 3600000);
  }
  await db.prepare('INSERT INTO articles(title,content,tags,author_id) VALUES (?,?,?,?)').run('路由回归文章', '原有正文', '["日常"]', 1);
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening'); cleanup.push(() => new Promise(resolve => server.close(resolve)));
  const vite = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), cacheDir, mode: 'localpreview', logLevel: 'error', server: { host: '127.0.0.1', port: 0, proxy: { '/api': { target: 'http://127.0.0.1:' + server.address().port } } } });
  cleanup.push(() => vite.close()); await vite.listen();
  const base = 'http://127.0.0.1:' + vite.httpServer.address().port;
  const browser = await chromium.launch({ headless: true, channel: process.env.BLOG_TEST_BROWSER_CHANNEL || 'msedge' }); cleanup.push(() => browser.close());
  const diagnostics = [];
  async function open(route = '/', token = '') {
    const context = await browser.newContext({ reducedMotion: 'reduce' }); cleanup.push(() => context.close());
    await context.addInitScript(token => { localStorage.setItem('mowu-pet', 'off'); if (token) sessionStorage.setItem('blog-token', token); }, token);
    await context.route('**/*', route => route.request().url().startsWith(base + '/') ? route.continue() : route.abort());
    const page = await context.newPage();
    page.on('pageerror', e => diagnostics.push(e.message));
    page.on('console', message => { if (/same key|Encountered two children/.test(message.text())) diagnostics.push(message.text()); });
    await page.goto(base + '/#' + route);
    return page;
  }
  async function navigate(page, route, selector) {
    await page.evaluate(route => { location.hash = route; }, route);
    await page.locator(selector).first().waitFor();
  }

  await t.test('标签深链接、刷新、损坏编码和首页锚点保持原行为', async () => {
    const page = await open('/tags/' + encodeURIComponent('日常'));
    await page.getByRole('heading', { name: '#日常', exact: true }).waitFor();
    await page.locator('.archive-row').waitFor();
    await page.reload(); await page.locator('.archive-row').waitFor();
    assert.match(page.url(), /#\/tags\//);
    await navigate(page, '/tags/%E0', '.archive-page');
    assert.equal(await page.locator('.archive-page h1').innerText(), '文章归档');
    await navigate(page, 'articles', '.hero-card');
    await page.locator('.article-grid').waitFor();
  });

  await t.test('旧后台别名、页面刷新和设置浮层切页重置，无重复后台或残留加载文字', async () => {
    const page = await open('/security', 'stage7-owner');
    await page.getByRole('heading', { name: '站主登录报备', exact: true }).waitFor();
    await page.getByText('尚未绑定设备，请在本机测试服务中完成绑定。', { exact: true }).waitFor();
    assert.equal(await page.locator('.admin-sidebar a[aria-current=page]').getAttribute('href'), '#/admin/security');
    await navigate(page, '/appearance', '.admin-content .settings-page');
    assert.equal(await page.locator('.admin-sidebar a[aria-current=page]').getAttribute('href'), '#/admin/appearance');
    await page.reload(); await page.locator('.admin-content .settings-page').waitFor();
    await navigate(page, '/management', '.management-row');
    assert.equal(await page.locator('.admin-sidebar a[aria-current=page]').getAttribute('href'), '#/admin/users');
    await page.getByRole('button', { name: '展开用户设置', exact: true }).click();
    await page.locator('.settings-overlay[open]').waitFor();
    await navigate(page, '/admin/articles', '.admin-table-wrap');
    assert.equal(await page.locator('.settings-overlay').count(), 0);
    assert.equal(await page.locator('.admin-shell').count(), 1);
    assert.equal(await page.getByText('正在打开页面…', { exact: true }).count(), 0);
  });

  await t.test('注册真实验证码、刷新保持登录、评论发表删除、退出和再次登录', async () => {
    const page = await open();
    await page.getByRole('button', { name: /加入小站/ }).click();
    await page.locator('#auth-username').fill('结构新用户');
    await page.locator('#auth-password').fill(password); await page.locator('#auth-confirm').fill(password);
    await page.locator('#auth-email').fill('stage7@example.com');
    const delivered = page.waitForResponse(response => response.url().endsWith('/api/auth/verification-code'));
    await page.getByRole('button', { name: '获取验证码', exact: true }).click();
    assert.equal((await delivered).status(), 200);
    assert.ok(sent.get('stage7@example.com'));
    await page.locator('#auth-code').fill(sent.get('stage7@example.com'));
    await page.locator('.auth-submit').click();
    await page.locator('.account').waitFor();
    await page.reload(); await page.locator('.account').waitFor();
    assert.match(await page.locator('.account').innerText(), /结构新用户/);
    await page.getByRole('button', { name: '阅读 →', exact: true }).first().click();
    await page.locator('.article-body').waitFor();
    await page.getByLabel('发表你的评论').fill('结构重构评论');
    await page.getByRole('button', { name: '发表评论', exact: true }).click();
    await page.locator('.comment').getByText('结构重构评论', { exact: true }).waitFor();
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: '删除评论', exact: true }).click();
    await page.getByText('还没有评论，来分享第一个想法吧。', { exact: true }).waitFor();
    await page.getByRole('button', { name: '退出', exact: true }).click();
    await page.locator('.account').waitFor({ state: 'detached' });
    assert.equal(await page.evaluate(() => sessionStorage.getItem('blog-token')), null);
    await page.getByRole('button', { name: '登录', exact: true }).first().click();
    await page.locator('#auth-username').fill('结构新用户'); await page.locator('#auth-password').fill(password);
    await page.locator('.auth-submit').click(); await page.locator('.account').waitFor();
    await navigate(page, '/admin', '.admin-shell');
    await page.getByText('当前账号尚未验证，或没有后台管理权限。', { exact: true }).waitFor();
    assert.equal(await page.locator('.admin-sidebar nav a').count(), 0);
  });

  await t.test('后台专用登录沿用staff-login，文章新增编辑删除及评论模块保持可用', async () => {
    const page = await open('/admin');
    await page.getByRole('button', { name: '登录账号', exact: true }).click();
    await page.locator('#auth-username').fill('结构admin'); await page.locator('#auth-password').fill(password);
    const loggedIn = page.waitForResponse(response => response.url().endsWith('/api/auth/staff-login'));
    await page.locator('.auth-submit').click(); assert.equal((await loggedIn).status(), 200);
    await page.locator('.admin-metrics').waitFor();
    await navigate(page, '/admin/articles', '.admin-table-wrap');
    await page.getByRole('button', { name: '＋ 发布文章', exact: true }).click();
    await page.getByLabel('标题', { exact: true }).fill('后台重构文章');
    await page.getByLabel('正文', { exact: true }).fill('后台组件独立后仍可保存');
    await page.getByRole('button', { name: '保存并发布', exact: true }).click();
    const row = page.locator('tr').filter({ hasText: '后台重构文章' }); await row.waitFor();
    await row.getByRole('button', { name: '编辑', exact: true }).click();
    await page.getByLabel('标题', { exact: true }).fill('后台重构文章已修改');
    await page.getByRole('button', { name: '保存并发布', exact: true }).click();
    await page.locator('tr').filter({ hasText: '后台重构文章已修改' }).waitFor();
    page.once('dialog', dialog => dialog.accept());
    await page.locator('tr').filter({ hasText: '后台重构文章已修改' }).getByRole('button', { name: '删除', exact: true }).click();
    await page.locator('tr').filter({ hasText: '后台重构文章已修改' }).waitFor({ state: 'detached' });
    await navigate(page, '/admin/comments', '.admin-content h2');
    await page.getByText('暂无评论。', { exact: true }).waitFor();
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM articles').get()).n, 1);
  });
  await t.test('后台分组导航四宽度昼夜可达、收起恢复焦点及列表键盘滚动', async () => {
    const page = await open('/admin/articles', 'stage7-owner');
    for (const width of [1440, 820, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      for (const theme of ['light', 'dark']) {
        await page.evaluate(theme => localStorage.setItem('blog-theme', theme), theme);
        await page.reload();
        await page.locator('.admin-page' + (theme === 'dark' ? '.dark' : ':not(.dark)')).waitFor();
        await page.locator('.admin-table-wrap').waitFor();
        assert.equal(await page.locator('.admin-nav-group').count(), 5);
        assert.equal(await page.locator('.admin-sidebar nav a').count(), 12);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        if (width <= 960) {
          const toggle = page.getByRole('button', { name: '展开管理菜单', exact: true });
          await toggle.click();
          assert.equal(await page.locator('.admin-sidebar nav').evaluate(el => el.scrollWidth <= el.clientWidth), true);
          await page.locator('.admin-sidebar nav a[aria-current=page]').click();
          assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
          assert.equal(await toggle.evaluate(el => el === document.activeElement), true);
          await toggle.click();
          await page.locator('.admin-sidebar nav a').first().focus();
          await page.keyboard.press('Escape');
          assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
          assert.equal(await toggle.evaluate(el => el === document.activeElement), true);
        }
        const table = page.getByRole('region', { name: '文章列表，可左右滚动', exact: true });
        await table.focus();
        if (width <= 390) {
          await page.keyboard.press('ArrowRight');
          await page.waitForFunction(() => document.querySelector('.admin-table-wrap').scrollLeft > 0);
        }
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        for (const selector of ['.wheel-launcher', '.settings-dock-toggle']) {
          assert.equal(await page.locator(selector).evaluate(el => {
            const rect = el.getBoundingClientRect();
            return rect.width >= 44 && rect.height >= 44 && document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)?.closest('button') === el;
          }), true);
        }
      }
    }
    await page.context().close();
  });
  assert.deepEqual(diagnostics, []);
});
