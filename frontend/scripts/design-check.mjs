// Fixed local fixtures: stage 8 before/after UI evidence, no production requests.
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
const output = resolve(root, '../private/design-stage8'), folder = join(output, phase);
await mkdir(folder, { recursive: true });
const app = createApp({ dbPath: ':memory:', authLimit(req, res, next) { next(); } }), db = app.locals.db;
let server, browser;
try {
  await db.ready;
  await db.prepare('INSERT INTO users(username,password_hash,role,verified_at,created_at) VALUES (?,?,?,?,?)').run('mowu', 'isolated-only', 'owner', '2026-01-01', '2026-01-01T00:00:00Z');
  await db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(tokenHash('design-owner'), 1, Date.now() + 3600000);
  const fixtures = [
    ['把一整个秋天，装进口袋里', '秋天总是很短，短到来不及认真道别。\n\n## 一场没有目的的散步\n周末关掉闹钟，沿着河岸一直走。风里有桂花的味道，路边的长椅刚好晒到太阳。\n\n## 留住这些小事\n生活不总有值得纪念的大事件。早餐的热气、路边的花、刚好合拍的一首歌，都可以成为今天的注脚。\n\n### 写在最后\n愿我们都能在普通的日子里，找到一点属于自己的光。', ['生活','随记']],
    ['在代码里，留一扇看风景的窗', '比起追逐最新的技术，更想把一件小事做好。这个博客，就是我留给自己的慢慢生长的空间。', ['代码','创造']],
    ['周末的正确打开方式：什么也不安排', '一杯咖啡，一本翻到一半的书。把时间还给自己，也把注意力还给眼前的生活。', ['生活']],
    ['写给路过这里的你', '互联网很大，小站很小。谢谢你在无数页面之间，停在了这里。愿这一小片空间，能让你稍作停留。', ['随记']],
  ];
  for (const [i,[title,content,tags]] of fixtures.entries()) await db.prepare('INSERT INTO articles(title,content,tags,author_id,created_at,updated_at) VALUES (?,?,?,?,?,?)').run(title, content, JSON.stringify(tags), 1, `2026-11-0${5-i}T02:00:00Z`, '2026-11-05T02:00:00Z');
  await db.prepare('INSERT INTO comments(article_id,user_id,content,created_at) VALUES (?,?,?,?)').run(1, 1, '把普通日子写下来，本身就是一件很浪漫的事。', '2026-11-06T02:00:00Z');
  const site = express(); site.use(express.static(join(root, 'dist'))); site.use(app);
  server = site.listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const call = (path, body) => fetch(base + '/api' + path, { method:'POST', headers:{Authorization:'Bearer design-owner','Content-Type':'application/json'},body:JSON.stringify(body)});
  const uploaded = await call('/content-media',{image:dataUrl(png),purpose:'article',name:'验收图片.png'}); assert.equal(uploaded.status,201);
  const image='/api'+(await uploaded.json()).path;
  await db.prepare('UPDATE articles SET content=content||? WHERE id=1').run('\n\n![一片绿色的测试图片]('+image+')');
  for(const [kind,body] of [['photos',{title:'窗边的光',content:'隔离测试照片',image}],['music',{title:'留一点时间给音乐',content:'隔离测试歌单',url:'https://example.invalid/test.mp3',image}],['about',{title:'你好，我是 mowu',content:'在这里记录生活，也记录成为自己的过程。'}]]) assert.equal((await call('/content/'+kind,body)).status,201);
  await db.prepare('UPDATE content_media SET created_at=?').run(Date.parse('2026-01-01'));
  await db.prepare('UPDATE site_content SET created_at=?,updated_at=?').run(Date.parse('2026-01-01'),Date.parse('2026-01-01'));
  const scenarios=[];
  for(const [device,width] of [['desktop',1440],['mobile',390],['tablet',820]]) for(const view of ['home','list','detail','search']) scenarios.push([device+'-'+view,width,'light',view]);
  scenarios.push(['desktop-dark',1440,'dark','home'],['mobile-dark',390,'dark','home'],['desktop-search-empty',1440,'light','search-empty'],['mobile-search-error',390,'light','search-error']);
  for(const view of ['archive','settings','photos','music','members','about','feedback','admin','admin-media']) scenarios.push(['desktop-'+view,1440,'light',view]);
  scenarios.push(['mobile-admin',390,'light','admin']);
  browser=await chromium.launch({headless:true,channel:process.env.BLOG_TEST_BROWSER_CHANNEL||'msedge'});
  const results=[];
  for(const [name,width,theme,view] of scenarios){
    const context=await browser.newContext({viewport:{width,height:960},reducedMotion:'reduce',timezoneId:'Asia/Shanghai'});
    try{
      await context.addInitScript(theme=>{localStorage.setItem('blog-theme',theme);localStorage.setItem('mowu-pet','off');sessionStorage.setItem('blog-token','design-owner');},theme);
      await context.route('**/*',route=>{
        if(!route.request().url().startsWith(base+'/'))return route.abort();
        if(view==='search-error'&&route.request().url().includes('/api/search?'))return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'搜索服务暂不可用，请稍后重试。'})});
        return route.continue();
      });
      const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
      await page.clock.setFixedTime(new Date('2026-11-07T12:00:00+08:00'));
      const route=view.startsWith('search')?'/search':view==='admin-media'?'/admin/media':['home','list','detail'].includes(view)?'/':'/'+view;
      await page.goto(base+'/#'+route);
      if(view.startsWith('admin'))await page.waitForFunction(()=>document.querySelector('.admin-header-user')?.textContent.includes('mowu'));
      else await page.locator('.account').waitFor();
      if(['home','list','detail'].includes(view)){
        await page.locator('.article-grid').waitFor();
        if(view==='list')await page.locator('#articles').evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
        if(view==='detail'){
          await page.locator('.article-grid article').filter({hasText:'把一整个秋天'}).getByRole('button',{name:'阅读 →',exact:true}).click();
          await page.locator('.comment').first().waitFor();
          await page.locator('.article-body img').waitFor();
          await page.waitForTimeout(600);
          await page.locator('.reading-page, .article-card.panel:has(.article-body)').evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
        }
      }else if(view.startsWith('search')){
        const input=page.locator('.site-search input[type=search]');await input.waitFor();
        await input.fill(view==='search-empty'?'找不到的内容xyz':'生活');
        if(view==='search')await page.locator('.site-search-result').first().waitFor();
        else if(view==='search-error')await page.getByRole('button',{name:'重新搜索',exact:true}).waitFor();
        else await page.getByText('没有找到匹配内容，换个关键词试试。',{exact:true}).waitFor();
      }else{
        const selectors={archive:'.archive-row',settings:'.avatar-settings',photos:'.content-item',music:'.music-player',members:'.member-card',about:'.content-item',feedback:'.panel form',admin:'.admin-metrics','admin-media':'.admin-table-wrap tbody tr'};
        if(selectors[view])await page.locator(selectors[view]).first().waitFor();
      }
      await page.waitForTimeout(500);await page.evaluate(()=>document.fonts.ready);
      const shot=await page.screenshot({animations:'disabled',caret:'hide',mask:[page.locator('.site-status')]});await writeFile(join(folder,name+'.png'),shot);
      if(['desktop-home','mobile-home','desktop-detail','mobile-detail'].includes(name))await page.screenshot({path:join(folder,name+'-full.png'),fullPage:true,animations:'disabled',caret:'hide',mask:[page.locator('.site-status')]});
      const snapshot=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth>innerWidth,headings:[...document.querySelectorAll('h1,h2,h3')].map(e=>e.textContent),links:[...document.querySelectorAll('a[href]')].map(e=>e.getAttribute('href')),stylesheets:[...document.querySelectorAll('link[rel=stylesheet]')].map(e=>new URL(e.href).pathname)}));
      assert.deepEqual(errors,[]);assert.equal(snapshot.overflow,false,name+': horizontal overflow');
      let pixelChanges=null;
      if(phase==='after'&&view.startsWith('admin')){
        const before=await readFile(join(output,'before',name+'.png'));
        pixelChanges=await page.evaluate(async([a,b])=>{const pixels=async enc=>{const im=new Image();im.src='data:image/png;base64,'+enc;await im.decode();const c=document.createElement('canvas');c.width=im.width;c.height=im.height;const ctx=c.getContext('2d');ctx.drawImage(im,0,0);return ctx.getImageData(0,0,c.width,c.height).data};const[x,y]=await Promise.all([pixels(a),pixels(b)]);let n=0;for(let i=0;i<x.length;i+=4)if(x[i]!==y[i]||x[i+1]!==y[i+1]||x[i+2]!==y[i+2])n++;return n},[before.toString('base64'),shot.toString('base64')]);
        assert.equal(pixelChanges,0,'后台样式必须保持不变');
      }
      results.push({name,...snapshot,pixelChanges,errors});console.log(JSON.stringify({name,overflow:snapshot.overflow,pixelChanges}));
    }finally{await context.close();}
  }
  await writeFile(join(output,phase+'.json'),JSON.stringify(results,null,2));
}finally{await browser?.close();if(server)await new Promise(resolve=>server.close(resolve));await db.close();}

