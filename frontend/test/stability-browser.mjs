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

test('阶段17真实Edge：上传竞态与读取失败恢复', async t => {
  const cleanup = [];
  t.after(async () => { for (const close of cleanup.reverse()) await close(); });
  const cacheRoot = resolve(tmpdir()), cacheDir = await mkdtemp(join(cacheRoot, 'mowu-stage17-'));
  cleanup.push(() => {
    if (dirname(resolve(cacheDir)) !== cacheRoot || !basename(cacheDir).startsWith('mowu-stage17-')) throw Error('测试缓存路径异常');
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
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  cleanup.push(() => new Promise(resolve => server.close(resolve)));
  const vite = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), cacheDir, mode: 'localpreview', logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, proxy: { '/api': { target: 'http://127.0.0.1:' + server.address().port } } } });
  await vite.listen(); cleanup.push(() => vite.close());
  const base = 'http://127.0.0.1:' + vite.httpServer.address().port;
  const browser = await chromium.launch({ headless: true, channel: process.env.BLOG_TEST_BROWSER_CHANNEL || 'msedge' });
  cleanup.push(() => browser.close());
  const errors = [];
  const share = process.env.BLOG_STAGE17_SHARE;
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
    const page = await context.newPage(); page.setDefaultTimeout(6000);
    page.on('pageerror', error => errors.push(error.message));
    return page;
  }

  const { png, dataUrl } = require('../../backend/test/image-fixtures');
  const evidence = [];
  async function call(endpoint, method='GET', body) {
    const response=await fetch('http://127.0.0.1:'+server.address().port+'/api'+endpoint,{method,headers:{Authorization:'Bearer browser-article-owner','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
    assert.ok(response.ok,'fixture API '+endpoint+': '+response.status);
    return response.status===204?null:response.json();
  }
  // Populate through the real API, not invented response bodies.
  await call('/management/visitors');
  await db.prepare('INSERT INTO visitors(key,first_seen,last_seen) VALUES (?,?,?)').run('a'.repeat(64),Date.now(),Date.now());
  await db.prepare('INSERT INTO page_visitors(key,first_seen,last_seen) VALUES (?,?,?)').run('a'.repeat(64),Date.now(),Date.now());
  let scenarioIndex=0;
  async function scenario(name, action) {
    scenarioIndex++;
    if(process.env.BLOG_STAGE17_SMOKE==='1' && scenarioIndex>2)return; // Explicit pre-fix smoke only; final run leaves this unset.
    await t.test(name,async()=>{const start=Date.now();await action();evidence.push({name,passed:true,ms:Date.now()-start});});
  }
  async function goto(page,route){await page.goto(base+'/#/admin/'+route);await page.locator('.admin-shell').waitFor();}
  async function failure(page,endpoint){await page.route('**/api'+endpoint,route=>route.request().method()==='GET'?route.fulfill({status:503,json:{error:'阶段17隔离故障'}}):route.continue());}
  async function snapshot(page,name){await capture(page,name+'-1440');await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await capture(page,name+'-390');await page.setViewportSize({width:1440,height:960});}
  async function held(page,endpoint) {
    let release,arrived,finished;const gate=new Promise(r=>release=r),received=new Promise(r=>arrived=r),done=new Promise(r=>finished=r);
    let used=false;
    const handler=async route=>{
      if(used)return route.continue();used=true;
      const response=await route.fetch();arrived();await gate;
      try{await route.fulfill({response});}catch(error){if(!/closed|cancel|handled|disposed/i.test(error.message))throw error;}finally{finished();}
    };
    await page.route('**/api'+endpoint,handler);
    return {received,release,finish:async()=>{release();await done;await page.unroute('**/api'+endpoint,handler);}};
  }
  async function countRequests(page,endpoint){const counter={n:0};page.on('request',r=>{if(new URL(r.url()).pathname==='/api'+endpoint)counter.n++;});return counter;}
  const image={name:'阶段17真实图.png',mimeType:'image/png',buffer:png};
  await scenario('账号失败访客成功：独立展示与单接口重试去重',async()=>{
    const page=await open('owner');const users=await countRequests(page,'/management/users'),visitors=await countRequests(page,'/management/visitors');
    await failure(page,'/management/users');await goto(page,'users');
    await page.getByRole('alert').filter({hasText:'阶段17隔离故障'}).waitFor();
    await page.locator('.management-row').filter({hasText:'访客 aaaaaaaaaa'}).waitFor();
    await snapshot(page,'users-partial-error');
    const previous=visitors.n, initialUsers=users.n;await page.unroute('**/api/management/users');
    const hold=await held(page,'/management/users');
    await page.getByRole('button',{name:'重试账号',exact:true}).evaluate(el=>{el.click();el.click();el.click();});await hold.received;
    assert.equal(users.n,initialUsers+1);assert.equal(visitors.n,previous);await hold.finish();
    await page.locator('.management-row').filter({hasText:'组合-owner'}).waitFor();
    assert.equal(await page.getByRole('alert').filter({hasText:'阶段17隔离故障'}).count(),0);await page.close();
  });
  await scenario('成员首次失败：结束加载并刷新恢复',async()=>{
    const page=await open('owner');await failure(page,'/management/members?page=1');await goto(page,'members');
    await page.getByRole('alert').waitFor();assert.equal(await page.getByText('正在加载成员…',{exact:true}).count(),0);
    await snapshot(page,'members-error');await page.unroute('**/api/management/members?page=1');
    await page.getByRole('button',{name:'刷新状态',exact:true}).click();await page.locator('.admin-member-name').filter({hasText:'组合-owner'}).waitFor();
    assert.equal(await page.getByRole('alert').count(),0);await page.close();
  });
  await scenario('访客失败账号成功；两个接口失败均有独立重试',async()=>{
    const page=await open('owner');await failure(page,'/management/visitors');await goto(page,'users');await page.locator('.management-row').filter({hasText:'组合-owner'}).waitFor();
    await page.getByRole('button',{name:'重试访客',exact:true}).waitFor();await page.unroute('**/api/management/visitors');await page.getByRole('button',{name:'重试访客',exact:true}).click();await page.locator('.management-row').filter({hasText:'访客 aaaaaaaaaa'}).waitFor();
    await failure(page,'/management/visitors');await failure(page,'/management/users');await page.reload();
    await page.getByRole('button',{name:'重试账号',exact:true}).waitFor();await page.getByRole('button',{name:'重试访客',exact:true}).waitFor();
    assert.equal(await page.getByRole('alert').count(),2);assert.equal(await page.getByText('暂无账号。',{exact:true}).count(),0);
    await page.unroute('**/api/management/users');await page.getByRole('button',{name:'重试账号',exact:true}).click();await page.locator('.management-row').filter({hasText:'组合-owner'}).waitFor();assert.equal(await page.getByRole('alert').count(),1);await page.close();
  });
  await scenario('账号页卸载：迟到读取不覆盖重新进入后的结果',async()=>{
    const page=await open('owner'),hold=await held(page,'/management/users');await goto(page,'users');await hold.received;
    await page.evaluate(()=>location.hash='/admin/overview');await page.getByRole('heading',{name:'站点概览',exact:true}).waitFor();
    await db.prepare('UPDATE users SET username=? WHERE id=1').run('组合-owner-新名称');
    await page.evaluate(()=>location.hash='/admin/users');await page.locator('.management-row').filter({hasText:'组合-owner-新名称'}).waitFor();
    await hold.finish();await page.waitForTimeout(120);assert.equal(await page.locator('.management-row').filter({hasText:'组合-owner-新名称'}).count(),1);
    await db.prepare('UPDATE users SET username=? WHERE id=1').run('组合-owner');await page.close();
  });
  await scenario('成员快速分页与旧响应；刷新去重、后台暂停、恢复与卸载清理',async()=>{
    for(let i=0;i<62;i++)await db.prepare('INSERT INTO users(username,password_hash,role,verified_at) VALUES (?,?,?,?)').run('分页成员'+i,'isolated-only','user','2026-01-01');
    const page=await open('owner');await goto(page,'members');await page.locator('.admin-member-name').filter({hasText:'组合-owner'}).waitFor();
    const hold=await held(page,'/management/members?page=2');await page.getByRole('button',{name:'下一页',exact:true}).click();await hold.received;
    await page.getByRole('button',{name:'上一页',exact:true}).click();await page.locator('.admin-member-name').filter({hasText:'组合-owner'}).waitFor();await hold.finish();await page.waitForTimeout(120);
    assert.match(await page.locator('.actions').innerText(),/第 1 页/);assert.equal(await page.locator('.admin-member-name').filter({hasText:'组合-owner'}).count(),1);
    const counter=await countRequests(page,'/management/members');const slow=await held(page,'/management/members?page=1');
    await page.getByRole('button',{name:'刷新状态',exact:true}).evaluate(el=>{el.click();el.click();el.click();});await slow.received;assert.equal(counter.n,1);await slow.finish();await page.getByText('正在加载成员…',{exact:true}).waitFor({state:'detached'});
    await page.clock.install();await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});
    const before=counter.n;await page.clock.fastForward(65000);assert.equal(counter.n,before);
    await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:false});document.dispatchEvent(new Event('visibilitychange'));});
    await page.getByText('正在加载成员…',{exact:true}).waitFor({state:'detached'});await page.waitForTimeout(100);assert.equal(counter.n,before+1);
    const polling=await held(page,'/management/members?page=1');await page.clock.fastForward(30000);await polling.received;
    await page.evaluate(()=>location.hash='/admin/overview');await page.getByRole('heading',{name:'站点概览',exact:true}).waitFor();await polling.finish();const exitCount=counter.n;await page.clock.fastForward(65000);assert.equal(counter.n,exitCount);await page.close();
  });

  await scenario('四类真实空列表：加载、错误与空数据明确区分',async()=>{
    const page=await open('owner');
    for(const [route,text]of[['articles','暂无文章，点击“发布文章”开始。'],['comments','暂无评论。'],['media','暂无图片资源。'],['content','该板块还没有内容。']]){
      await goto(page,route);await page.getByText(text,{exact:true}).waitFor();assert.equal(await page.getByRole('alert').count(),0);assert.equal(await page.getByText('正在加载列表…',{exact:true}).count(),0);await capture(page,route+'-empty');
    }await page.close();
  });
  await call('/articles','POST',{title:'权限组合阅读文章',content:'正文可读标记',tags:['回归']});
  for(const route of ['content','articles'])for(const transition of ['cancel','new','switch','compress'])await scenario(route+'：上传/压缩期间'+transition+'，迟到资源不写新草稿也不删除服务器媒体',async()=>{
    const page=await open('owner');await goto(page,route);
    const add=()=>page.getByRole('button',{name:route==='content'?'＋ 添加内容':'＋ 发布文章',exact:true}).click();await add();
    if(transition==='compress')await page.evaluate(()=>{window.bitmapEntered=false;const real=window.createImageBitmap;window.createImageBitmap=async(...args)=>{window.bitmapEntered=true;await new Promise(r=>window.releaseBitmap=r);return real(...args);};});
    const before=(await db.prepare('SELECT COUNT(*) n FROM content_media').get()).n;
    let deletes=0;page.on('request',r=>{if(r.method()==='DELETE'&&r.url().includes('/content-media/'))deletes++;});
    const hold=transition==='compress'?null:await held(page,'/content-media');
    await page.locator('.admin-editor input[type=file]').setInputFiles(image);
    if(hold)await hold.received;else await page.waitForFunction(()=>window.bitmapEntered);
    if(transition==='cancel'){await page.getByRole('button',{name:'取消',exact:true}).click();await add();}
    else if(transition==='switch'&&route==='content'){await page.locator('.content-kind-tabs button').nth(1).click();await add();}
    else if(transition==='switch'){await page.getByRole('row').filter({hasText:'权限组合阅读文章'}).getByRole('button',{name:'编辑',exact:true}).click();await page.getByRole('heading',{name:'编辑文章',exact:true}).waitFor();}
    else await add();
    const input=route==='content'?page.locator('.admin-editor input[type=text]').last():page.locator('textarea.editor');
    const original=await input.inputValue();if(hold)await hold.finish();else await page.evaluate(()=>window.releaseBitmap());await page.waitForTimeout(200);
    assert.equal(await input.inputValue(),original);assert.equal(deletes,0);assert.equal((await db.prepare('SELECT COUNT(*) n FROM content_media').get()).n,Number(before)+(hold?1:0));
    assert.equal(await page.locator('.admin-editor input[type=file]').isEnabled(),true);await page.close();
  });
  for(const route of ['content','articles'])await scenario(route+'：真实上传失败可重试，保存快速双击只写一次',async()=>{
    const page=await open('owner');await goto(page,route);await page.getByRole('button',{name:route==='content'?'＋ 添加内容':'＋ 发布文章',exact:true}).click();
    await page.route('**/api/content-media',r=>r.fulfill({status:503,json:{error:'阶段17隔离故障'}}));await page.locator('.admin-editor input[type=file]').setInputFiles(image);await page.getByRole('alert').filter({hasText:'阶段17隔离故障'}).waitFor();
    await page.unroute('**/api/content-media');await page.locator('.admin-editor input[type=file]').setInputFiles(image);
    if(route==='content')await page.locator('.image-drop img').waitFor();else await page.waitForFunction(()=>document.querySelector('textarea.editor').value.includes('/api/content-media/'));
    await page.locator('.admin-editor input').first().fill('阶段17保存'+route);
    if(route==='articles')await page.locator('.admin-editor input').nth(1).fill('稳定性');
    const counter=await countRequests(page,route==='content'?'/content/projects':'/articles');const start=counter.n;
    await page.getByRole('button',{name:'保存并发布',exact:true}).evaluate(el=>{el.click();el.click();el.click();});
    await page.locator('.admin-editor').waitFor({state:'detached'});assert.equal(counter.n,start+1+(route==='content'?1:0));
    await page.getByText('阶段17保存'+route,{exact:true}).waitFor();await snapshot(page,route+'-saved');await page.close();
  });
  await scenario('文章详情迟到不覆盖新建/另一文章；详情失败可重试',async()=>{
    const second=await call('/articles','POST',{title:'阶段17第二篇',content:'第二篇正文',tags:[]});
    const page=await open('owner');await goto(page,'articles');await page.getByRole('cell',{name:'权限组合阅读文章',exact:true}).waitFor();
    const first=await db.prepare('SELECT id FROM articles WHERE title=?').get('权限组合阅读文章');
    const hold=await held(page,'/management/articles/'+first.id);await page.getByRole('row').filter({hasText:'权限组合阅读文章'}).getByRole('button',{name:'编辑',exact:true}).click();await hold.received;
    await page.getByRole('button',{name:'＋ 发布文章',exact:true}).click();await hold.finish();assert.equal(await page.locator('.admin-editor input').first().inputValue(),'');
    const id=second.id??(await db.prepare('SELECT id FROM articles WHERE title=?').get('阶段17第二篇')).id;
    const other=await held(page,'/management/articles/'+first.id);await page.getByRole('row').filter({hasText:'权限组合阅读文章'}).getByRole('button',{name:'编辑',exact:true}).click();await other.received;await page.getByRole('row').filter({hasText:'阶段17第二篇'}).getByRole('button',{name:'编辑',exact:true}).click();await page.getByRole('heading',{name:'编辑文章',exact:true}).waitFor();await other.finish();assert.equal(await page.locator('textarea.editor').inputValue(),'第二篇正文');
    await failure(page,'/management/articles/'+id);await page.getByRole('row').filter({hasText:'阶段17第二篇'}).getByRole('button',{name:'编辑',exact:true}).click();await page.getByRole('button',{name:'重试文章',exact:true}).waitFor();
    await page.unroute('**/api/management/articles/'+id);await page.getByRole('button',{name:'重试文章',exact:true}).click();await page.getByRole('heading',{name:'编辑文章',exact:true}).waitFor();assert.equal(await page.locator('textarea.editor').inputValue(),'第二篇正文');await page.close();
  });
  for(const [route,endpoint,empty]of[['articles','/management/articles','暂无文章，点击“发布文章”开始。'],['comments','/management/comments','暂无评论。'],['media','/content-media/management','暂无图片资源。'],['content','/content/projects','该板块还没有内容。']])await scenario(route+'：首次失败与空态分离、真实重试、卸载迟到读取',async()=>{
    const page=await open('owner');await failure(page,endpoint);await goto(page,route);await page.getByRole('alert').filter({hasText:'阶段17隔离故障'}).waitFor();assert.equal(await page.getByText(empty,{exact:true}).count(),0);assert.equal(await page.getByText('正在加载列表…',{exact:true}).count(),0);
    await snapshot(page,route+'-load-error');await page.unroute('**/api'+endpoint);const hold=await held(page,endpoint);
    await page.getByRole('button',{name:'重试加载',exact:true}).evaluate(el=>{el.click();el.click();});await hold.received;
    await page.evaluate(()=>location.hash='/admin/overview');await page.getByRole('heading',{name:'站点概览',exact:true}).waitFor();await hold.finish();
    await page.evaluate(route=>location.hash='/admin/'+route,route);await page.getByText('正在加载列表…',{exact:true}).waitFor({state:'detached'});assert.equal(await page.getByRole('alert').filter({hasText:'阶段17隔离故障'}).count(),0);await page.close();
  });
  for(const route of ['articles','comments','media','content'])await scenario(route+'：删除已成功但列表刷新失败，重试不重复删除',async()=>{
    let title='删除刷新'+route,id;
    if(route==='articles'){await call('/articles','POST',{title,content:'删除正文',tags:[]});id=(await db.prepare('SELECT id FROM articles WHERE title=?').get(title)).id;}
    if(route==='comments'){const a=await db.prepare('SELECT id FROM articles LIMIT 1').get();const c=await call('/articles/'+a.id+'/comments','POST',{content:title});id=c.id;}
    if(route==='media'){const u=await call('/content-media','POST',{purpose:'article',name:title,image:dataUrl(png)});id=u.path.split('/').at(-1);await db.prepare('UPDATE content_media SET created_at=? WHERE media_key=?').run(Date.now()-8*86400000,id);}
    if(route==='content'){await call('/content/projects','POST',{title,content:'隔离正文',url:'',image:''});}
    const page=await open('owner');await goto(page,route);const row=route==='comments'?page.locator('.feedback-item').filter({hasText:title}):route==='content'?page.locator('.feedback-item').filter({hasText:title}):page.getByRole('row').filter({hasText:title});await row.waitFor();
    const endpoint={articles:'/management/articles',comments:'/management/comments',media:'/content-media/management',content:'/content/projects'}[route];let deletes=0;page.on('request',r=>{if(r.method()==='DELETE')deletes++;});
    await failure(page,endpoint);page.once('dialog',d=>d.accept());await row.getByRole('button',{name:route==='comments'?'删除评论':'删除',exact:true}).evaluate(el=>{el.click();el.click();});
    await page.getByRole('alert').filter({hasText:'阶段17隔离故障'}).waitFor();assert.equal(deletes,1);assert.equal(await row.count(),0);await snapshot(page,route+'-delete-refresh-error');
    await page.unroute('**/api'+endpoint);await page.getByRole('button',{name:'重试加载',exact:true}).click();await page.getByRole('alert').filter({hasText:'阶段17隔离故障'}).waitFor({state:'detached'});assert.equal(deletes,1);assert.equal(await row.count(),0);
    if(route==='articles')assert.equal(await db.prepare('SELECT id FROM articles WHERE id=?').get(id),undefined);
    if(route==='media')assert.equal(await db.prepare('SELECT media_key FROM content_media WHERE media_key=?').get(id),undefined);
    await page.close();
  });
  for(const route of ['articles','content'])await scenario(route+'：保存成功刷新失败仍保留成功事实并可重试',async()=>{
    const page=await open('owner');await goto(page,route);await page.getByRole('button',{name:route==='content'?'＋ 添加内容':'＋ 发布文章',exact:true}).click();await page.locator('.admin-editor input').first().fill('保存刷新'+route);await page.locator('.admin-editor textarea').fill('保存成功正文');
    const endpoint=route==='articles'?'/management/articles':'/content/projects';await failure(page,endpoint);await page.getByRole('button',{name:'保存并发布',exact:true}).click();await page.getByRole('alert').filter({hasText:'阶段17隔离故障'}).waitFor();assert.equal(await page.locator('.admin-editor').count(),0);
    const table=route==='articles'?'articles':'site_content';assert.equal(Number((await db.prepare('SELECT COUNT(*) n FROM '+table+' WHERE title=?').get('保存刷新'+route)).n),1);
    await page.unroute('**/api'+endpoint);await page.getByRole('button',{name:'重试加载',exact:true}).click();await page.getByText('保存刷新'+route,{exact:true}).waitFor();await page.close();
  });

  await scenario('媒体：删除期间旧库存读取迟到，不复活已删除行',async()=>{
    const u=await call('/content-media','POST',{purpose:'article',name:'旧库存交错.png',image:dataUrl(png)}),id=u.path.split('/').at(-1);
    await db.prepare('UPDATE content_media SET created_at=? WHERE media_key=?').run(Date.now()-8*86400000,id);
    const page=await open('owner');await goto(page,'media');const row=page.getByRole('row').filter({hasText:'旧库存交错.png'});await row.waitFor();
    const old=await held(page,'/content-media/management');await page.getByRole('button',{name:'↻ 刷新列表',exact:true}).click();await old.received;
    page.once('dialog',d=>d.accept());await row.getByRole('button',{name:'删除',exact:true}).click();await row.waitFor({state:'detached'});await page.getByText('正在加载列表…',{exact:true}).waitFor({state:'detached'});await old.finish();
    assert.equal(await row.count(),0);assert.equal(await db.prepare('SELECT media_key FROM content_media WHERE media_key=?').get(id),undefined);await page.close();
  });
  await scenario('评论：取消不写入、删除失败保留数据、再次确认可恢复，卸载不发旧刷新',async()=>{
    const a=await db.prepare('SELECT id FROM articles LIMIT 1').get(),c=await call('/articles/'+a.id+'/comments','POST',{content:'删除失败重试评论'});
    const page=await open('owner');await goto(page,'comments');const row=page.locator('.feedback-item').filter({hasText:'删除失败重试评论'});await row.waitFor();let writes=0,reads=0;
    page.on('request',r=>{if(r.method()==='DELETE')writes++;if(new URL(r.url()).pathname==='/api/management/comments')reads++;});
    page.once('dialog',d=>d.dismiss());await row.getByRole('button',{name:'删除评论',exact:true}).click();assert.equal(writes,0);
    await page.route('**/api/comments/'+c.id,r=>r.fulfill({status:503,json:{error:'隔离删除失败'}}));page.once('dialog',d=>d.accept());await row.getByRole('button',{name:'删除评论',exact:true}).click();await page.locator('.notice.error').filter({hasText:'隔离删除失败'}).waitFor();assert.equal(await row.count(),1);assert.ok(await db.prepare('SELECT id FROM comments WHERE id=?').get(c.id));
    await page.unroute('**/api/comments/'+c.id);const late=await held(page,'/comments/'+c.id);page.once('dialog',d=>d.accept());await row.getByRole('button',{name:'删除评论',exact:true}).evaluate(el=>{el.click();el.click();});await late.received;assert.equal(writes,2);
    await page.evaluate(()=>location.hash='/admin/overview');await page.getByRole('heading',{name:'站点概览',exact:true}).waitFor();const before=reads;await late.finish();await page.waitForTimeout(120);assert.equal(reads,before);assert.equal(await db.prepare('SELECT id FROM comments WHERE id=?').get(c.id),undefined);await page.close();
  });
  assert.deepEqual(errors,[],'无未处理浏览器异常');
  if(share){const {writeFile}=await import('node:fs/promises');await writeFile(join(share,'scenario-records.json'),JSON.stringify(evidence,null,2));}
});
