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
const { png } = require('../../backend/test/image-fixtures');
const { chromium } = await import(process.env.BLOG_TEST_PLAYWRIGHT_MODULE || 'playwright');

test('原创刊物前台：导航、阅读、安全文本、主题及窄屏回归', async t => {
  const cleanup = [];
  t.after(async()=>{for(const close of cleanup.reverse())await close();});
  const tempRoot=resolve(tmpdir()),cacheDir=await mkdtemp(join(tempRoot,'mowu-stage8-'));
  cleanup.push(()=>{if(dirname(resolve(cacheDir))!==tempRoot||!basename(cacheDir).startsWith('mowu-stage8-'))throw Error('测试缓存路径异常');return rm(cacheDir,{recursive:true,force:true});});
  const app=createApp({dbPath:':memory:',authLimit(req,res,next){next();}}),db=app.locals.db;
  cleanup.push(()=>db.close());await db.ready;
  await db.prepare('INSERT INTO users(username,password_hash,role,verified_at) VALUES (?,?,?,?)').run('mowu','isolated-only','owner','2026-01-01');
  await db.prepare('INSERT INTO articles(title,content,tags,author_id) VALUES (?,?,?,?)').run('有目录的日常','序言\n\n# 第一章\n正文。\n\n## 第二节\n<img src=x onerror="window.unsafe=true">','["生活"]',1);
  await db.prepare('INSERT INTO articles(title,content,tags,author_id) VALUES (?,?,?,?)').run('纯文本的日常','原样正文\n\n保持空行。','["随记"]',1);
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');cleanup.push(()=>new Promise(resolve=>server.close(resolve)));
  const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),cacheDir,mode:'localpreview',logLevel:'error',server:{host:'127.0.0.1',port:0,proxy:{'/api':{target:'http://127.0.0.1:'+server.address().port}}}});
  cleanup.push(()=>vite.close());await vite.listen();const base='http://127.0.0.1:'+vite.httpServer.address().port;
  const browser=await chromium.launch({headless:true,channel:process.env.BLOG_TEST_BROWSER_CHANNEL||'msedge'});cleanup.push(()=>browser.close());
  const errors=[],output=process.env.BLOG_JOURNAL_SCREENSHOT_DIR||fileURLToPath(new URL('../../private/design-stage8/extra/',import.meta.url));await mkdir(output,{recursive:true});
  async function open(width=1440,appearance=false){
    const context=await browser.newContext({viewport:{width,height:960},reducedMotion:'reduce'});cleanup.push(()=>context.close());
    await context.addInitScript(()=>{localStorage.setItem('blog-theme','light');localStorage.setItem('mowu-pet','off');});
    await context.route('**/*',route=>{
      const url=route.request().url();if(!url.startsWith(base+'/'))return route.abort();
      if(url===base+'/api/appearance'&&appearance)return route.fulfill({json:{kind:'image',source:'/api/test-wallpaper',updatedAt:1}});
      if(url===base+'/api/test-wallpaper')return route.fulfill({body:png,contentType:'image/png'});
      if(url.includes('/api/github-projects'))return route.fulfill({status:503,json:{error:'隔离测试：项目服务暂不可用'}});
      return route.continue();
    });
    const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
    await page.goto(base+'/#/');await page.locator('.article-grid').waitFor();return page;
  }
  async function shot(page,name){await page.screenshot({path:join(output,name+'.png'),animations:'disabled',caret:'hide',mask:[page.locator('.site-status')]});}
  const noOverflow=page=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);

  await t.test('目录键盘打开、Escape关闭并归还焦点，所有原板块保持入口',async()=>{
    const page=await open();const summary=page.locator('.journal-menu > summary');
    await summary.focus();await page.keyboard.press('Enter');assert.equal(await page.locator('.journal-menu').getAttribute('open'),'');
    for(const route of ['/daily','/playground','/experience','/github','/tools','/folia','/members','/feedback','/photos','/music','/projects','/moments','/chatter','/friends','/about'])assert.equal(await page.locator('.journal-menu-sheet a[href="#'+route+'"]').count(),1);
    await page.keyboard.press('Escape');assert.equal(await page.locator('.journal-menu').getAttribute('open'),null);
    assert.equal(await summary.evaluate(el=>el===document.activeElement),true);
    await summary.click();await page.locator('.journal-menu-sheet a[href="#/about"]').click();await page.locator('.content-page').waitFor();
    assert.equal(await page.locator('.journal-menu').getAttribute('open'),null);assert.match(page.url(),/#\/about$/);
  });
  await t.test('阅读目录滚动/聚焦不改路由，HTML保持文本，返回列表可用',async()=>{
    const page=await open();await page.locator('.article-grid article').filter({hasText:'有目录的日常'}).getByRole('button',{name:'阅读 →',exact:true}).click();
    await page.locator('.reading-index').waitFor();const hash=new URL(page.url()).hash;
    assert.equal(await page.locator('.reading-header h1').innerText(),'有目录的日常');
    await page.locator('.reading-index button').last().click();
    assert.equal(new URL(page.url()).hash,hash);assert.equal(await page.evaluate(()=>document.activeElement.id),'article-section-2');
    assert.equal(await page.locator('.article-body img').count(),0);assert.match(await page.locator('.article-body').innerText(),/<img src=x/);assert.equal(await page.evaluate(()=>window.unsafe),undefined);
    await page.getByRole('button',{name:'← 返回文章列表',exact:true}).click();await page.locator('.hero-card').waitFor();
    await page.locator('.article-grid article').filter({hasText:'纯文本的日常'}).getByRole('button',{name:'阅读 →',exact:true}).click();await page.locator('.reading-header').waitFor();
    assert.equal(await page.locator('.reading-index').count(),0);assert.equal(await page.locator('.article-body').innerText(),'原样正文\n\n保持空行。');
    await page.locator('.skip-link').focus();await page.keyboard.press('Enter');assert.equal(await page.evaluate(()=>document.activeElement.classList.contains('reading-page')),true);
  });
  await t.test('320/390/820窄屏、明暗主题及登录注册弹窗可读可操作',async()=>{
    for(const width of [320,390,820]){
      const page=await open(width);assert.equal(await noOverflow(page),true);
      const boundaries=await page.locator('.story-featured').evaluate(card=>{
        const cover=card.querySelector('.article-cover').getBoundingClientRect(),copy=card.querySelector('.story-copy').getBoundingClientRect(),bounds=card.getBoundingClientRect();
        return {coverBottom:cover.bottom,copyTop:copy.top,copyBottom:copy.bottom,cardBottom:bounds.bottom};
      });
      if(width<=520)assert.ok(boundaries.coverBottom<=boundaries.copyTop+1,'手机封面不能遮盖标题与摘要');
      assert.ok(boundaries.copyBottom<=boundaries.cardBottom+1,'首篇正文不能溢出文章卡片');
      if(width===390)await shot(page,'mobile-guest-home');
      await page.getByLabel('主题模式',{exact:true}).selectOption('dark');await page.locator('.journal.dark').waitFor();assert.equal(await noOverflow(page),true);
      await page.getByLabel('主题模式',{exact:true}).selectOption('light');
      await page.getByRole('button',{name:'登录',exact:true}).click();await page.locator('.auth-dialog[open]').waitFor();assert.equal(await noOverflow(page),true);
      if(width===390)await shot(page,'mobile-login');
      await page.keyboard.press('Escape');await page.locator('.auth-dialog').waitFor({state:'detached'});
      await page.getByRole('button',{name:/加入小站/}).click();await page.locator('.auth-dialog[open]').waitFor();assert.equal(await noOverflow(page),true);
      await page.keyboard.press('Escape');await page.locator('.auth-dialog').waitFor({state:'detached'});
    }
  });
  await t.test('壁纸仍渲染，内容保持可读；工具和外部板块保留明确失败状态',async()=>{
    const page=await open(1440,true);await page.locator('.journal.has-wallpaper').waitFor();await page.locator('.personal-wallpaper img').evaluate(img=>img.decode());
    assert.equal(await page.locator('.personal-wallpaper').isVisible(),true);await shot(page,'desktop-wallpaper');
    for(const [route,selector] of [['tools','.converter-form'],['playground','.toy-card'],['github','.github-page [role=alert]'],['daily','.daily-card [role=alert]']]){
      await page.evaluate(route=>{location.hash='/'+route;},route);if(route==='playground'){
        await page.locator('.toy-copy').filter({hasText:'火山哥哥小游戏合集'}).waitFor();
        assert.equal(await page.locator('.toy-card').count(),2);
        for(const [name,url] of [['前往 Toy 广场 ↗','https://www.bilibili.com/btoy/square/'],['火山哥哥小游戏合集 ↗','https://www.bilibili.com/toy/GameHub/index.html']]){
          const link=page.getByRole('link',{name,exact:true});await link.waitFor();
          assert.equal(await link.getAttribute('href'),url);assert.equal(await link.getAttribute('target'),'_blank');assert.equal(await link.getAttribute('rel'),'noopener noreferrer');
        }
      }else await page.locator(selector).waitFor();assert.equal(await noOverflow(page),true);await shot(page,'desktop-'+route);
    }
    await page.evaluate(()=>{location.hash='/tools';});await page.locator('.converter-form').waitFor();
    await page.locator('input[type=file]').setInputFiles({name:'sample.png',mimeType:'image/png',buffer:png});await page.getByRole('button',{name:'转换图片 ↗',exact:true}).click();
    await page.getByRole('link',{name:'下载图片 ↓',exact:true}).waitFor();assert.equal(await page.locator('.converter-result img').evaluate(img=>img.complete&&img.naturalWidth>0),true);
    await page.getByRole('button',{name:'展开用户设置',exact:true}).click();await page.locator('.settings-overlay[open]').waitFor();await page.keyboard.press('Escape');await page.locator('.settings-overlay').waitFor({state:'detached'});
    assert.deepEqual(errors,[]);
  });
});
