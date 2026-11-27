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
const { chromium } = await import(process.env.BLOG_TEST_PLAYWRIGHT_MODULE || 'playwright');

test('阶段16真实Edge：高风险操作确认、取消和防重复提交', async t => {
  const cleanup = [];
  t.after(async () => { for (const close of cleanup.reverse()) await close(); });
  const cacheRoot = resolve(tmpdir()), cacheDir = await mkdtemp(join(cacheRoot, 'mowu-risk-confirm-'));
  cleanup.push(() => {
    if (dirname(resolve(cacheDir)) !== cacheRoot || !basename(cacheDir).startsWith('mowu-risk-confirm-')) throw Error('测试缓存路径异常');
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
      .run('组合-' + name, 'isolated-only', role, '2026-01-01', JSON.stringify({ 'article.read': read, 'article.manage': manage, 'site.manage': name === 'both' }));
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
  const share = process.env.BLOG_STAGE16_SHARE;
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

  const owner = await open('owner');
  const dialogs = [];
  async function answer(page, accept, pattern, action, promptText) {
    let seen = false;
    const handler = async dialog => {
      seen = true; dialogs.push({ type: dialog.type(), message: dialog.message(), accept });
      assert.match(dialog.message(), pattern);
      if (accept) await dialog.accept(promptText); else await dialog.dismiss();
    };
    page.once('dialog', handler); await action(); assert.equal(seen, true, '必须出现确认窗口');
  }
  async function users() { await owner.goto(base + '/#/admin/users'); await owner.reload(); await owner.locator('.management-row').filter({ hasText: '组合-user-read' }).waitFor(); }
  const account = name => owner.locator('.management-row').filter({ has: owner.locator('strong', { hasText: '组合-' + name }) });
  let writes = [];
  owner.on('request', req => { if (['POST','PATCH','PUT','DELETE'].includes(req.method()) && /\/api\/management\//.test(req.url())) writes.push({ method:req.method(),path:new URL(req.url()).pathname,body:req.postDataJSON() }); });
  await t.test('账号封禁原因、取消与解封对象确认，不发送取消的写请求', async () => {
    await users(); const row = account('user-read');
    let n = writes.length;
    await answer(owner, false, /封禁.*组合-user-read.*原因/, () => row.getByRole('button',{name:'封禁账号',exact:true}).click());
    assert.equal(writes.length,n);
    owner.once('dialog', dialog => dialog.accept('违规测试原因'));
    // The second dialog is the actual mutation confirmation, after the reason.
    const confirmation = new Promise(resolve => {
      owner.on('dialog', async function second(dialog) {
        if (dialog.type() !== 'confirm') return;
        owner.off('dialog',second); dialogs.push({message:dialog.message(),accept:false});
        assert.match(dialog.message(),/组合-user-read/); assert.match(dialog.message(),/违规测试原因/); await dialog.dismiss();resolve();
      });
    });
    await row.getByRole('button',{name:'封禁账号',exact:true}).click();await confirmation;
    assert.equal(writes.length,n);
    owner.once('dialog', dialog => dialog.accept('保留封禁原因'));
    const confirmed = new Promise(resolve => owner.on('dialog',async function second(dialog){if(dialog.type()!=='confirm')return;owner.off('dialog',second);await dialog.accept();resolve();}));
    await row.getByRole('button',{name:'封禁账号',exact:true}).click();await confirmed;
    await row.getByRole('button',{name:'解除封禁',exact:true}).waitFor();
    assert.equal(writes.at(-1).body.reason,'保留封禁原因'); n=writes.length;
    await answer(owner,false,/解除封禁[\s\S]*组合-user-read[\s\S]*不会更改角色/,()=>row.getByRole('button',{name:'解除封禁',exact:true}).click());
    assert.equal(writes.length,n);
    await answer(owner,true,/组合-user-read/,()=>row.getByRole('button',{name:'解除封禁',exact:true}).click());
    await row.getByRole('button',{name:'封禁账号',exact:true}).waitFor();
  });
  await t.test('访客封禁与解封确认显示完整对象，当前浏览器保护保留',async()=>{
    const visitor='e'.repeat(64),now=Date.now();
    await db.prepare('INSERT INTO visitors(key,first_seen,last_seen) VALUES (?,?,?)').run(tokenHash(visitor),now,now);
    await db.prepare('INSERT INTO page_visitors(key,first_seen,last_seen) VALUES (?,?,?)').run(tokenHash(visitor),now,now);
    await users();const row=owner.locator('.management-row').filter({hasText:'访客 '+tokenHash(visitor).slice(0,10)});
    owner.once('dialog',d=>d.accept('访客原因'));
    const confirmed=new Promise(resolve=>owner.on('dialog',async function second(d){if(d.type()!=='confirm')return;owner.off('dialog',second);assert.ok(d.message().includes(tokenHash(visitor)));await d.accept();resolve();}));
    await row.getByRole('button',{name:'封禁访客',exact:true}).click();await confirmed;
    await row.getByRole('button',{name:'解除封禁',exact:true}).waitFor();const n=writes.length;
    await answer(owner,false,/解除封禁[\s\S]*访客/,()=>row.getByRole('button',{name:'解除封禁',exact:true}).click());assert.equal(writes.length,n);
    await answer(owner,true,/访客/,()=>row.getByRole('button',{name:'解除封禁',exact:true}).click());
    await row.getByRole('button',{name:'封禁访客',exact:true}).waitFor();
  });
  await t.test('角色与个人权限差异、取消后修改重新确认、失败恢复与重复点击仅一次',async()=>{
    await users();let row=account('user-denied');await row.getByText('角色与权限',{exact:true}).click();
    await row.getByRole('combobox',{name:'身份',exact:true}).selectOption('admin');
    await row.getByRole('combobox',{name:'组合-user-denied的阅读文章',exact:true}).selectOption('true');
    await capture(owner,'authorization-changes-desktop');
    let n=writes.length;
    await answer(owner,false,/组合-user-denied[\s\S]*用户 → 管理员[\s\S]*阅读文章：禁止 → 允许/,()=>row.getByRole('button',{name:'保存授权',exact:true}).click());assert.equal(writes.length,n);
    await row.getByRole('combobox',{name:'组合-user-denied的阅读文章',exact:true}).selectOption('default');
    let first=true;
    await owner.route('**/api/management/users/7',async route=>{if(route.request().method()==='PATCH'&&first){first=false;return route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({error:'隔离模拟保存失败'})});}return route.continue();});
    await answer(owner,true,/阅读文章：禁止 → 默认/,()=>row.getByRole('button',{name:'保存授权',exact:true}).click());
    await owner.getByRole('alert').filter({hasText:'隔离模拟保存失败'}).waitFor();
    assert.equal((await db.prepare('SELECT role FROM users WHERE username=?').get('组合-user-denied')).role,'user');
    let release,started;const gate=new Promise(resolve=>release=resolve),seen=new Promise(resolve=>started=resolve);let intercepted=0;
    await owner.unroute('**/api/management/users/7');
    await owner.route('**/api/management/users/7',async route=>{if(route.request().method()==='PATCH'){intercepted++;started();await gate;}return route.continue();});
    owner.once('dialog',d=>{assert.match(d.message(),/禁止 → 默认/);return d.accept();});
    await row.getByRole('button',{name:'保存授权',exact:true}).evaluate(button=>{button.click();button.click();});
    await seen;
    assert.equal(intercepted,1);release();
    await owner.getByRole('status').filter({hasText:'角色与权限已更新'}).waitFor();
    row=account('user-denied');await row.getByText('角色与权限',{exact:true}).click();
    await row.getByRole('combobox',{name:'身份',exact:true}).selectOption('user');
    await answer(owner,true,/管理员 → 用户/,()=>row.getByRole('button',{name:'保存授权',exact:true}).click());
    await owner.waitForFunction(()=>[...document.querySelectorAll('.management-row')].some(r=>r.textContent.includes('组合-user-denied')&&r.querySelector('.role-badge')?.textContent==='用户'));
    await owner.unroute('**/api/management/users/7');
  });
  await t.test('全局禁用只改变草稿、确认总结影响，取消不写，修改后重新确认',async()=>{
    await owner.goto(base+'/#/admin/permissions');await owner.getByRole('button',{name:'全部禁用',exact:true}).waitFor();let n=writes.length;
    await owner.getByRole('button',{name:'全部禁用',exact:true}).click();assert.equal(writes.length,n);
    await capture(owner,'global-permissions-draft');
    await answer(owner,false,/高风险[\s\S]*所有已验证普通用户[\s\S]*阅读文章：允许 → 禁用/,()=>owner.getByRole('button',{name:'保存统一权限',exact:true}).click());assert.equal(writes.length,n);
    await owner.getByRole('checkbox').first().check();
    await answer(owner,true,/阅读评论：允许 → 禁用/,()=>owner.getByRole('button',{name:'保存统一权限',exact:true}).click());
    await owner.getByRole('status').filter({hasText:'普通用户权限已更新'}).waitFor();
    assert.equal(writes.at(-1).body.enabled['article.read'],true);
    await owner.getByRole('button',{name:'一键恢复默认（全部开启）',exact:true}).click();
    await answer(owner,true,/禁用 → 允许/,()=>owner.getByRole('button',{name:'保存统一权限',exact:true}).click());
    await owner.getByRole('status').filter({hasText:'普通用户权限已更新'}).waitFor();
  });
  await t.test('背景图片先预览，取消零写入，确认后发布及恢复默认',async()=>{
    await owner.goto(base+'/#/admin/appearance');await owner.locator('.settings-page input[type=file]').waitFor();let n=writes.length;
    const wallpaperPng=Buffer.from(await owner.evaluate(()=>{const c=document.createElement('canvas');c.width=640;c.height=360;const x=c.getContext('2d');x.fillStyle='#e7dcc7';x.fillRect(0,0,640,360);x.fillStyle='#a83929';x.beginPath();x.arc(440,130,75,0,Math.PI*2);x.fill();x.fillStyle='#263e32';x.fillRect(0,275,640,85);x.font='30px system-ui';x.fillText('LOCAL PREVIEW / TEST',28,68);return c.toDataURL('image/png').split(',')[1];}),'base64');
    await owner.locator('.settings-page input[type=file]').setInputFiles({name:'确认前不发布.png',mimeType:'image/png',buffer:wallpaperPng});
    await owner.getByRole('heading',{name:'待发布预览',exact:true}).waitFor();assert.equal(writes.length,n);
    assert.equal(await db.prepare('SELECT * FROM site_appearance WHERE id=1').get(),undefined);
    await owner.waitForFunction(()=>{const image=document.querySelector('img[alt="待发布背景预览"]');return image?.complete&&image.naturalWidth>0;});
    await capture(owner,'wallpaper-preview-desktop');
    for(const width of [320,390,820]){await owner.setViewportSize({width,height:900});await owner.getByRole('heading',{name:'全站背景',exact:true}).click();assert.equal(await owner.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await capture(owner,'local-image-preview-'+width);}
    await owner.evaluate(()=>localStorage.setItem('blog-theme','dark'));await owner.reload();
    await owner.locator('.admin-page.dark').waitFor();
    await owner.locator('.settings-page input[type=file]').setInputFiles({name:'夜间预览.png',mimeType:'image/png',buffer:wallpaperPng});
    await owner.getByRole('heading',{name:'待发布预览',exact:true}).waitFor();await capture(owner,'local-image-preview-dark');
    await owner.evaluate(()=>localStorage.setItem('blog-theme','light'));await owner.reload();
    await owner.locator('.settings-page input[type=file]').setInputFiles({name:'确认前不发布.png',mimeType:'image/png',buffer:wallpaperPng});
    await owner.getByRole('heading',{name:'待发布预览',exact:true}).waitFor();
    await owner.setViewportSize({width:1440,height:960});
    await answer(owner,false,/确认前不发布.png[\s\S]*所有访客/,()=>owner.getByRole('button',{name:'确认发布背景',exact:true}).click());assert.equal(writes.length,n);
    await owner.getByRole('button',{name:'取消预览',exact:true}).click();assert.equal(writes.length,n);
    await owner.locator('.settings-page input[type=file]').setInputFiles({name:'正式确认.png',mimeType:'image/png',buffer:wallpaperPng});
    await owner.getByRole('heading',{name:'待发布预览',exact:true}).waitFor();
    await answer(owner,true,/正式确认.png/,()=>owner.getByRole('button',{name:'确认发布背景',exact:true}).click());
    await owner.getByText('全站背景已发布，其他访客刷新网页后即可看到',{exact:true}).waitFor();n=writes.length;
    await answer(owner,false,/移除当前已发布[\s\S]*不会删除文章/,()=>owner.getByRole('button',{name:'恢复默认背景',exact:true}).click());assert.equal(writes.length,n);
    await answer(owner,true,/恢复默认/,()=>owner.getByRole('button',{name:'恢复默认背景',exact:true}).click());
    await owner.getByText('已恢复全站默认背景',{exact:true}).waitFor();assert.equal(await db.prepare('SELECT * FROM site_appearance WHERE id=1').get(),undefined);
  });
  await t.test('直链预览快照、失败可重试、快速双击只发布一次，手机布局',async()=>{
    const input=owner.getByRole('textbox',{name:'HTTPS 图片或视频直链',exact:true});
    await input.fill('https://example.invalid/confirmed.png');await owner.getByRole('button',{name:'预览直链背景',exact:true}).click();
    await input.fill('https://example.invalid/not-previewed.png');
    await owner.setViewportSize({width:390,height:844});await capture(owner,'wallpaper-preview-mobile');
    assert.equal(await owner.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    for(const width of [320,820,1440]){await owner.setViewportSize({width,height:900});assert.equal(await owner.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await capture(owner,'wallpaper-preview-'+width);}
    let first=true;
    await owner.route('**/api/management/appearance',async route=>{if(route.request().method()==='PUT'&&first){first=false;return route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({error:'隔离模拟发布失败'})});}return route.continue();});
    await answer(owner,true,/confirmed.png/,()=>owner.getByRole('button',{name:'确认发布背景',exact:true}).click());
    await owner.getByRole('status').filter({hasText:'隔离模拟发布失败'}).waitFor();
    assert.equal(await owner.getByRole('button',{name:'确认发布背景',exact:true}).isEnabled(),true);
    owner.once('dialog',d=>{assert.match(d.message(),/confirmed.png/);return d.accept();});let n=writes.length;
    await owner.getByRole('button',{name:'确认发布背景',exact:true}).evaluate(b=>{b.click();b.click();});
    await owner.getByText('全站背景已发布，其他访客刷新网页后即可看到',{exact:true}).waitFor();assert.equal(writes.length,n+1);
    assert.equal(writes.at(-1).body.url,'https://example.invalid/confirmed.png');
    assert.equal((await db.prepare('SELECT url FROM site_appearance WHERE id=1').get()).url,'https://example.invalid/confirmed.png');
  });
  await t.test('管理员与非staff原有入口限制保持，直接请求角色/全局修改拒绝',async()=>{
    for(const name of ['both','user-denied','guest']){
      const p=await open(name);await p.goto(base+'/#/admin/permissions');
      await p.locator('.admin-shell').waitFor();
      if(name!=='guest')await p.waitForFunction(name=>document.querySelector('.admin-header-user')?.textContent.includes('组合-'+name),name);
      assert.equal(await p.getByRole('button',{name:'保存统一权限',exact:true}).count(),0);
      for(const [path,method,body] of [['/management/role-policy','PUT',{enabled:{'article.read':false,'comment.read':false,'comment.create':false}}],['/management/users/7','PATCH',{role:'admin'}]])assert.equal((await request(p,path,method,body)).status,name==='guest'?401:403);
      await p.goto(base+'/#/admin/appearance');
      if(name==='both'){await p.getByRole('heading',{name:'全站背景',exact:true}).waitFor();assert.equal(await p.locator('input[type=file]').count(),1);}
      else {await p.locator('.admin-shell').waitFor();assert.equal(await p.getByRole('button',{name:'预览直链背景',exact:true}).count(),0);}
    }
  });
  await t.test('封禁、全局权限与恢复背景失败后保留状态，重试重新确认且不重复提交',async()=>{
    await users();const row=account('read');
    await owner.route('**/api/management/users/2/ban',route=>route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({error:'隔离模拟封禁失败'})}));
    owner.once('dialog',d=>d.accept('原因不丢失'));
    const confirmed=new Promise(resolve=>owner.on('dialog',async function second(d){if(d.type()!=='confirm')return;owner.off('dialog',second);await d.accept();resolve();}));
    await row.getByRole('button',{name:'封禁账号',exact:true}).click();await confirmed;
    await owner.getByRole('alert').filter({hasText:'隔离模拟封禁失败'}).waitFor();
    assert.equal((await db.prepare('SELECT banned FROM users WHERE id=2').get()).banned,0);
    assert.equal(await row.getByRole('button',{name:'封禁账号',exact:true}).isEnabled(),true);
    await owner.unroute('**/api/management/users/2/ban');
    await owner.goto(base+'/#/admin/permissions');await owner.getByRole('button',{name:'全部禁用',exact:true}).click();
    await owner.route('**/api/management/role-policy',async route=>route.request().method()==='PUT'?route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({error:'隔离模拟统一权限失败'})}):route.continue());
    await answer(owner,true,/高风险/,()=>owner.getByRole('button',{name:'保存统一权限',exact:true}).click());
    await owner.getByRole('status').filter({hasText:'隔离模拟统一权限失败'}).waitFor();
    assert.equal(await owner.getByRole('checkbox').first().isChecked(),false);
    await owner.unroute('**/api/management/role-policy');
    let n=writes.length;owner.once('dialog',d=>d.accept());
    await owner.getByRole('button',{name:'保存统一权限',exact:true}).evaluate(b=>{b.click();b.click();});
    await owner.getByRole('status').filter({hasText:'普通用户权限已更新'}).waitFor();assert.equal(writes.length,n+1);
    await owner.goto(base+'/#/admin/appearance');await owner.getByRole('button',{name:'恢复默认背景',exact:true}).waitFor();
    await owner.route('**/api/management/appearance',async route=>route.request().method()==='DELETE'?route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({error:'隔离模拟恢复失败'})}):route.continue());
    await answer(owner,true,/恢复默认/,()=>owner.getByRole('button',{name:'恢复默认背景',exact:true}).click());
    await owner.getByRole('status').filter({hasText:'隔离模拟恢复失败'}).waitFor();
    assert.ok(await db.prepare('SELECT * FROM site_appearance WHERE id=1').get());
    assert.equal(await owner.getByRole('button',{name:'恢复默认背景',exact:true}).isEnabled(),true);
    await owner.unroute('**/api/management/appearance');
    n=writes.length;owner.once('dialog',d=>d.accept());
    await owner.getByRole('button',{name:'恢复默认背景',exact:true}).evaluate(b=>{b.click();b.click();});
    await owner.getByText('已恢复全站默认背景',{exact:true}).waitFor();assert.equal(writes.length,n+1);
  });
  if(share){const {writeFile}=await import('node:fs/promises');await writeFile(join(share,'confirmation-records.json'),JSON.stringify(dialogs,null,2));}
  assert.deepEqual(errors,[]);
});
