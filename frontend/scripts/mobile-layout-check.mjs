// Local-only mobile review. Real Express + memory SQLite; no production requests.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { once } from 'node:events';
import { readFile, mkdir, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
const require=createRequire(import.meta.url);
const {createApp}=require('../../backend/app');
const {tokenHash}=require('../../backend/security');
const {chromium}=await import(process.env.BLOG_TEST_PLAYWRIGHT_MODULE||'playwright');
const phase=process.argv[2];assert.ok(['before','after'].includes(phase));
const root=fileURLToPath(new URL('..',import.meta.url));
const output=resolve(process.env.BLOG_MOBILE_REVIEW_OUTPUT||resolve(root,'../private/mobile-stage8')),folder=join(output,phase);
await mkdir(folder,{recursive:true});
if(phase==='before'){
  await assert.rejects(readFile(join(output,'before.json')), {code:'ENOENT'},'不能覆盖原始截图基线');
}
const cacheRoot=resolve(tmpdir()),cacheDir=await mkdtemp(join(cacheRoot,'mowu-mobile8-'));
async function cleanCache(){
  assert.ok(dirname(resolve(cacheDir))===cacheRoot&&basename(cacheDir).startsWith('mowu-mobile8-'),'缓存清理路径异常');
  await rm(cacheDir,{recursive:true,force:true});
}
const app=createApp({dbPath:':memory:',authLimit(req,res,next){next();}}),db=app.locals.db;
let server,vite,browser;
const results=[];
try{
  await db.ready;
  await db.prepare('INSERT INTO users(username,password_hash,role,verified_at) VALUES (?,?,?,?)').run('mowu','isolated-only','owner','2026-01-01');
  await db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(tokenHash('mobile-review'),1,Date.now()+3600000);
  const content='开篇：屏幕很小，生活很大。\n\n# 留一点空白\n'+('这是移动阅读验收的真实测试正文。'.repeat(8)+'\n\n').repeat(5)+'## 最后的记录\n文字读到这里，也可以继续友善交流。';
  await db.prepare('INSERT INTO articles(title,content,tags,author_id,created_at,updated_at) VALUES (?,?,?,?,?,?)').run('生活里的小小留白',content,'["生活"]',1,'2026-11-01T00:00:00Z','2026-11-01T00:00:00Z');
  await db.prepare('INSERT INTO comments(article_id,user_id,content,created_at) VALUES (?,?,?,?)').run(1,1,'评论尾部也应该可以完整阅读和点击。','2026-11-02T00:00:00Z');
  server=app.listen(0,'127.0.0.1');await once(server,'listening');
  vite=await createServer({root,cacheDir,mode:'localpreview',logLevel:'error',server:{host:'127.0.0.1',port:0,proxy:{'/api':{target:'http://127.0.0.1:'+server.address().port}}}});
  await vite.listen();const base='http://127.0.0.1:'+vite.httpServer.address().port;
  browser=await chromium.launch({channel:process.env.BLOG_TEST_BROWSER_CHANNEL||'msedge',headless:true});
  const scenarios=[];
  for(const width of [320,390,820,1440])for(const view of ['home','detail','search','search-error'])scenarios.push({width,view,safe:false});
  if(phase==='after')for(const width of [320,390])for(const view of ['detail','search-error'])scenarios.push({width,view,safe:true});
  for(const {width,view,safe} of scenarios){
    const context=await browser.newContext({viewport:{width,height:960},reducedMotion:'reduce',timezoneId:'Asia/Shanghai'});
    try{
      await context.addInitScript(()=>{localStorage.setItem('blog-theme','light');localStorage.setItem('mowu-pet','off');sessionStorage.setItem('blog-token','mobile-review');});
      await context.route('**/*',route=>{
        if(!route.request().url().startsWith(base+'/'))return route.abort();
        if(view==='search-error'&&route.request().url().includes('/api/search?'))return route.fulfill({status:503,json:{error:'隔离测试：搜索服务暂不可用，请重试。'}});
        if(route.request().url()===base+'/pet.html')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>仅验证容器和开关，不加载外部模型</title>'});
        return route.continue();
      });
      const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
      if(safe){const cdp=await context.newCDPSession(page);await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets:{top:24,bottom:34,left:12,right:12}});}
      await page.clock.setFixedTime(new Date('2026-11-08T12:00:00+08:00'));
      await page.goto(base+'/#'+(view.startsWith('search')?'/search':'/'));await page.locator('.account').waitFor();
      if(phase==='before'&&process.env.BLOG_MOBILE_BASELINE_CSS){
        const original=await readFile(process.env.BLOG_MOBILE_BASELINE_CSS,'utf8');
        await page.locator('style[data-vite-dev-id$="/src/Journal.css"]').evaluate((el,css)=>{el.textContent=css;},original);
        await page.locator('meta[name=viewport]').evaluate(el=>el.content='width=device-width, initial-scale=1.0');
      }
      if(view==='detail'){
        await page.getByRole('button',{name:'阅读 →',exact:true}).first().click();await page.locator('.comment').waitFor();
        await page.locator('.article-body').evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
      }else if(view.startsWith('search')){
        await page.locator('.site-search input[type=search]').fill('生活');
        await page.locator(view==='search-error'?'.site-search .notice':'.site-search-result').first().waitFor();
      }else await page.locator('.article-grid').waitFor();
      await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(400);
      // Wait for web/system font layout before positioning. A one-pixel scroll
      // rounding difference must not masquerade as a reading-page style change.
      if(view==='detail')await page.locator('.article-body').evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
      const name=width+'-'+view+(safe?'-safe':''),snapshot=async suffix=>{
        const shot=await page.screenshot({animations:'disabled',caret:'hide',style:'.site-status { visibility:hidden!important; }'});
        await writeFile(join(folder,name+suffix+'.png'),shot);
        let pixels=null;
        if(phase==='after'&&width>=820){
          const previous=await readFile(join(output,'before',name+suffix+'.png'));
          pixels=await page.evaluate(async([a,b])=>{const decode=async data=>{const img=new Image();img.src='data:image/png;base64,'+data;await img.decode();const canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height;const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);return ctx.getImageData(0,0,canvas.width,canvas.height).data;};const[x,y]=await Promise.all([decode(a),decode(b)]);let n=0;for(let i=0;i<x.length;i+=4)if(x[i]!==y[i]||x[i+1]!==y[i+1]||x[i+2]!==y[i+2])n++;return n;},[previous.toString('base64'),shot.toString('base64')]);
          assert.equal(pixels,0,name+suffix+':桌面/平板视觉发生变化');
        }
        return pixels;
      };
      const pixelChanges=await snapshot('');
      const controls=await page.evaluate(()=>{
        const rect=el=>{const r=el.getBoundingClientRect();return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height};};
        return [...document.querySelectorAll('.settings-dock-toggle,.wheel-launcher,.pet-toggle')].filter(el=>el.getClientRects().length).map(el=>({label:el.getAttribute('aria-label')||el.textContent,...rect(el),position:getComputedStyle(el).position}));
      });
      const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);assert.equal(overflow,false);assert.deepEqual(errors,[]);
      if(phase==='after'&&width<=520){
        assert.equal(controls.length,3);
        for(const c of controls){assert.ok(c.width>=44&&c.height>=44,c.label+':触摸目标过小');assert.ok(c.left>=(safe?12:0)&&c.right<=width-(safe?12:0));assert.ok(c.bottom<=960-(safe?34:0));}
        for(let i=0;i<controls.length;i++)for(let j=i+1;j<controls.length;j++){const a=controls[i],b=controls[j];assert.ok(a.right<=b.left||b.right<=a.left||a.bottom<=b.top||b.bottom<=a.top,'固定控件重叠');}
        if(view.startsWith('search')){
          const columns=await page.locator('.search-workspace').evaluate(el=>{const [a,b]=[...el.children].map(x=>x.getBoundingClientRect());return a.bottom<=b.top||b.bottom<=a.top;});assert.equal(columns,true);
          const firstLink=page.locator('.search-shortcuts a').first();if(await firstLink.count())assert.equal(await firstLink.evaluate(el=>el.scrollWidth<=el.clientWidth),true);
        }
        // Native scrollIntoView must leave interactive reading/search content above the dock.
        const target=page.locator(view==='detail'?'.comment .read-button':view==='search-error'?'.site-search .notice button':view==='search'?'.site-search-result h3 button':'.article-grid .read-button').first();
        await target.evaluate(el=>el.scrollIntoView({block:'end',behavior:'instant'}));
        assert.ok((await target.boundingBox()).y+(await target.boundingBox()).height<=Math.min(...controls.map(c=>c.top))-8);
        if(view==='detail')await snapshot('-comments');
      }
      await page.evaluate(()=>window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'}));await page.waitForTimeout(100);
      const bottomPixelChanges=await snapshot('-bottom');
      if(phase==='after'&&width<=520){
        const footer=await page.locator('.footer-top').boundingBox();assert.ok(footer.y+footer.height<=Math.min(...controls.map(c=>c.top))-8,'页尾被固定控件挡住');
        await page.getByRole('button',{name:'展开用户设置',exact:true}).click();await page.locator('.settings-overlay[open]').waitFor();
        const dialog=await page.locator('.settings-overlay').boundingBox();assert.ok(dialog.y>=0&&dialog.y+dialog.height<=960-(safe?34:0));
        await page.keyboard.press('Escape');await page.locator('.settings-overlay').waitFor({state:'detached'});
        await page.getByRole('button',{name:'打开圆盘导航',exact:true}).click();await page.locator('.wheel-dialog[open]').waitFor();await page.keyboard.press('Escape');await page.locator('.wheel-dialog').waitFor({state:'detached'});
        await page.getByRole('button',{name:'唤醒看板猫 ✦',exact:true}).click();await page.locator('.pet-frame').waitFor();
        const frame=await page.locator('.pet-frame').boundingBox();assert.ok(frame.y>=0&&frame.y+frame.height<=Math.min(...controls.map(c=>c.top)));
        await page.getByRole('button',{name:'收起看板猫 ×',exact:true}).click();assert.equal(await page.locator('.pet-frame').count(),0);
      }
      results.push({name,overflow,pixelChanges,bottomPixelChanges,controls,errors,safe});console.log(JSON.stringify({name,pixelChanges,bottomPixelChanges}));
    }finally{await context.close();}
  }
  await writeFile(join(output,phase+'.json'),JSON.stringify(results,null,2));
}finally{
  await browser?.close();await vite?.close();if(server)await new Promise(resolve=>server.close(resolve));await db.close();
  await cleanCache();
}
