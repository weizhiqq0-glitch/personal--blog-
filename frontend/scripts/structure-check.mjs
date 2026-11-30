// Before/after production screenshots with fixed local fixtures and no external traffic.
// node scripts/structure-check.mjs before|after (build dist first with VITE_API_URL='.')
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { once } from 'node:events';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
const require = createRequire(import.meta.url);
const express = require('../../backend/node_modules/express');
const { createApp } = require('../../backend/app');
const { tokenHash } = require('../../backend/security');
const { png, dataUrl } = require('../../backend/test/image-fixtures');
const { chromium } = await import(process.env.BLOG_TEST_PLAYWRIGHT_MODULE || 'playwright');
const root = fileURLToPath(new URL('..', import.meta.url)), phase = process.argv[2];
assert.ok(['before', 'after'].includes(phase));
const output = resolve(root, '../private/structure-stage7'), folder = join(output, phase);
await mkdir(folder, { recursive: true });
const app = createApp({ dbPath: ':memory:', authLimit(req, res, next) { next(); } }), db = app.locals.db;
let server, browser;
try {
  await db.ready;
  for (const [i, role] of ['owner', 'admin', 'user'].entries()) {
    await db.prepare('INSERT INTO users(username,password_hash,role,verified_at,created_at) VALUES (?,?,?,?,?)').run('结构测试' + role, 'isolated-only', role, '2026-01-01', '2026-01-01T00:00:00Z');
    await db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(tokenHash('structure-' + role), i + 1, Date.now() + 3600000);
  }
  await db.prepare('INSERT INTO articles(title,content,tags,author_id,created_at,updated_at) VALUES (?,?,?,?,?,?)').run('保持原样的文章', '文章正文与评论保持独立。', '["日常"]', 1, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
  await db.prepare('INSERT INTO comments(article_id,user_id,content,created_at) VALUES (?,?,?,?)').run(1, 3, '保留原有评论。', '2026-01-01T00:00:00Z');
  const site = express();
  site.use(express.static(join(root, 'dist'))); site.use(app);
  server = site.listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const call = (path, body) => fetch(base + '/api' + path, { method: 'POST', headers: { Authorization: 'Bearer structure-owner', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const upload = await call('/content-media', { image: dataUrl(png), purpose: 'article', name: '共用图片.png' });
  assert.equal(upload.status, 201); const image = '/api' + (await upload.json()).path;
  await db.prepare('UPDATE content_media SET created_at=?').run(Date.parse('2026-01-01'));
  for (const [kind, body] of [['photos', { title: '小站照片', content: '保持照片展示方式', image }], ['music', { title: '测试歌单', content: '没有自动播放', url: 'https://example.invalid/isolated.mp3', image }]]) {
    const result = await call('/content/' + kind, body); assert.equal(result.status, 201);
  }
  await db.prepare('UPDATE site_content SET created_at=?,updated_at=?').run(Date.parse('2026-01-01'), Date.parse('2026-01-01'));
  const scenarios = [
    ['desktop-light', 1440, 'light', '/', '.article-grid'],
    ['desktop-dark', 1440, 'dark', '/', '.article-grid'],
    ['mobile-light', 390, 'light', '/', '.article-grid'],
    ['mobile-dark', 390, 'dark', '/', '.article-grid'],
    ['archive', 1440, 'light', '/archive', '.archive-page'],
    ['settings', 1440, 'light', '/settings', '.settings-page'],
    ['mobile-settings', 390, 'light', '/settings', '.settings-page'],
    ['admin', 1440, 'light', '/admin', '.admin-metrics'],
    ['admin-dark', 1440, 'dark', '/admin', '.admin-metrics'],
    ['admin-articles', 1440, 'light', '/admin/articles', '.admin-table-wrap'],
    ['admin-media', 1440, 'light', '/admin/media', '.admin-table-wrap tbody tr'],
    ['mobile-admin-media', 390, 'light', '/admin/media', '.admin-table-wrap tbody tr'],
    ['admin-feedback', 1440, 'light', '/admin/feedback', '.admin-feedback-empty'],
    ['music', 1440, 'light', '/music', '.music-player'],
    ['mobile-music', 390, 'light', '/music', '.music-player'],
    ['photos', 1440, 'light', '/photos', '.content-item'],
  ];
  browser = await chromium.launch({ headless: true, channel: process.env.BLOG_TEST_BROWSER_CHANNEL || 'msedge' });
  const results = [];
  for (const [name, width, theme, route, selector] of scenarios) {
    const context = await browser.newContext({ viewport: { width, height: 960 }, reducedMotion: 'reduce', timezoneId: 'Asia/Shanghai' });
    try {
      await context.addInitScript(theme => { localStorage.setItem('blog-theme', theme); localStorage.setItem('mowu-pet', 'off'); sessionStorage.setItem('blog-token', 'structure-owner'); }, theme);
      await context.route('**/*', route => route.request().url().startsWith(base + '/') ? route.continue() : route.abort());
      const page = await context.newPage(), errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.clock.setFixedTime(new Date('2026-11-07T12:00:00+08:00'));
      await page.goto(base + '/#' + route); await page.locator(selector).first().waitFor();
      if (route.startsWith('/admin')) { await page.waitForFunction(() => [...document.querySelectorAll('.admin-header-user')].some(el => el.textContent.includes('结构测试owner'))); if (route === '/admin') await page.waitForFunction(() => [...document.querySelectorAll('.admin-metrics div:last-child strong')].some(el => el.textContent === '3')); } else await page.locator('.account').waitFor();
      await page.waitForTimeout(350);
      await page.evaluate(() => document.fonts.ready);
      const pngBytes = await page.screenshot({ animations: 'disabled', caret: 'hide', mask: [page.locator('.site-status')] });
      await writeFile(join(folder, name + '.png'), pngBytes);
      const snapshot = await page.evaluate(() => ({
        headings: [...document.querySelectorAll('h1,h2,h3')].map(e => e.textContent),
        links: [...document.querySelectorAll('a[href]')].map(e => e.getAttribute('href')),
        stylesheets: [...document.querySelectorAll('link[rel=stylesheet]')].map(e => new URL(e.href).pathname),
        overflow: document.documentElement.scrollWidth > innerWidth,
        adminShells: document.querySelectorAll('.admin-shell').length,
        settingsDocks: document.querySelectorAll('.settings-dock-toggle').length,
        loadingFallbacks: [...document.querySelectorAll('[role=status]')].filter(el => el.textContent === '正在打开页面…').length,
      }));
      assert.deepEqual(errors, []);
      let pixelChanges = null;
      if (phase === 'after') {
        const oldBytes = await readFile(join(output, 'before', name + '.png'));
        pixelChanges = await page.evaluate(async ([before, after]) => {
          async function pixels(encoded) { const img = new Image(); img.src = 'data:image/png;base64,' + encoded; await img.decode(); const canvas = document.createElement('canvas'); canvas.width = img.width; canvas.height = img.height; const ctx = canvas.getContext('2d'); ctx.drawImage(img, 0, 0); return ctx.getImageData(0, 0, canvas.width, canvas.height).data; }
          const [a, b] = await Promise.all([pixels(before), pixels(after)]); let changed = 0;
          if (a.length !== b.length) return -1;
          for (let i = 0; i < a.length; i += 4) if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3]) changed++;
          return changed;
        }, [oldBytes.toString('base64'), pngBytes.toString('base64')]);
        const old = JSON.parse(await readFile(join(output, 'before.json'), 'utf8')).find(r => r.name === name);
        if (route.startsWith('/admin')) {
          // The original duplicate sibling keys left unauthorized/loading DOM on screen.
          // Retain that baseline as evidence; assert the repaired single workspace instead.
          assert.equal(snapshot.adminShells, 1);
          assert.equal(snapshot.settingsDocks, 1);
          assert.equal(snapshot.loadingFallbacks, 0);
          assert.deepEqual(snapshot.headings, old.headings.filter(title => title !== '管理后台'), name + ': content headings');
          assert.deepEqual([...new Set(snapshot.links)].sort(), [...new Set(old.links)].sort(), name + ': destinations');
        } else {
          assert.deepEqual(snapshot.headings, old.headings, name + ': headings');
          assert.deepEqual(snapshot.links, old.links, name + ': links');
        }
        assert.deepEqual(snapshot.stylesheets, old.stylesheets, name + ': CSS chunks');
      }
      results.push({ name, ...snapshot, pixelChanges, knownKeyFix: route.startsWith('/admin'), errors });
      console.log(JSON.stringify({ name, pixelChanges, overflow: snapshot.overflow, errors }));
    } finally { await context.close(); }
  }
  await writeFile(join(output, phase + '.json'), JSON.stringify(results, null, 2));
  if (phase === 'after') assert.ok(results.every(r => r.knownKeyFix || r.pixelChanges === 0), '截图存在差异，请检查 private/structure-stage7，不要直接更新基线');
} finally { await browser?.close(); if (server) await new Promise(resolve => server.close(resolve)); await db.close(); }
