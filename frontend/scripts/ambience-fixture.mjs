// Isolated browser fixture. No saved database, online API, email or external model.
import {createRequire} from 'node:module';
import {once} from 'node:events';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename,dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
const require=createRequire(import.meta.url);
const {createApp}=require('../../backend/app');
const {makePng,png}=require('../../backend/test/image-fixtures');
const {chromium}=await import(process.env.BLOG_TEST_PLAYWRIGHT_MODULE||'playwright');
export async function ambienceFixture({baselineApp,baselineRoot,headless=true,petDiagnostics=false,trailDiagnostics=false}={}){
  const cleanup=[];
  const close=async()=>{for(const fn of cleanup.reverse())await fn();};
  try{
    const tempRoot=resolve(tmpdir()),cacheDir=await mkdtemp(join(tempRoot,'mowu-stage9-'));
    cleanup.push(()=>{if(dirname(resolve(cacheDir))!==tempRoot||!basename(cacheDir).startsWith('mowu-stage9-'))throw Error('缓存清理路径异常');return rm(cacheDir,{recursive:true,force:true});});
    const app=createApp({dbPath:':memory:',authLimit(req,res,next){next();}}),db=app.locals.db;
    cleanup.push(()=>db.close());await db.ready;
    await db.prepare('INSERT INTO users(username,password_hash,role,verified_at) VALUES (?,?,?,?)').run('mowu','isolated-review-only','owner','2026-01-01');
    const imagePath='/api/content-media/'+'1'.repeat(32);
    await db.prepare('INSERT INTO articles(title,content,tags,author_id,created_at,updated_at) VALUES (?,?,?,?,?,?)').run('给平凡的日子，留一点空白','生活的留白，也是一种记录。\n\n# 纸页上的四季\n'+('慢慢读一段话，看看窗外的光。'.repeat(10)+'\n\n').repeat(3)+'![隔离测试配图]('+imagePath+')\n\n## 写在最后\n愿每一次停留，都有片刻安静。','["生活"]',1,'2026-11-01T00:00:00Z','2026-11-01T00:00:00Z');
    await db.prepare('INSERT INTO comments(article_id,user_id,content,created_at) VALUES (?,?,?,?)').run(1,1,'这是一条隔离测试评论。','2026-11-02T00:00:00Z');
    const server=app.listen(0,'127.0.0.1');await once(server,'listening');cleanup.push(()=>new Promise(done=>server.close(done)));
    const root=fileURLToPath(new URL('..',import.meta.url)),appPath=resolve(root,'src/App.jsx').replaceAll('\\','/');
    const plugins=baselineApp?[{name:'isolated-stage9-before',enforce:'pre',async load(id){if(id.split('?')[0].replaceAll('\\','/')===appPath)return readFile(baselineApp,'utf8');}}]:[];
    if(baselineRoot)plugins.push({name:'isolated-unified-before',enforce:'pre',async load(id){const path=id.split('?')[0].replaceAll('\\','/'),prefix=resolve(root).replaceAll('\\','/')+'/src/';if(path.startsWith(prefix))return readFile(join(baselineRoot,'frontend/src',path.slice(prefix.length)),'utf8');}});
    // Test-only observation of the real L2D instance. This plugin is never part
    // of dev/production configuration and does not stub the model or rendering.
    if(petDiagnostics)plugins.push({name:'isolated-pet-observer',enforce:'pre',transform(code,id){
      if(id.split('?')[0].replaceAll('\\','/').endsWith('/src/pet-runtime.js')){
        const needle='const engine = l2d?._state?.l2d2Model;';
        if(!code.includes(needle))throw Error('看板猫观察探针需要更新');
        return code.replace(needle,'globalThis.__petReviewL2D = l2d;\n  '+needle);
      }
    }});
    if(trailDiagnostics)plugins.push({name:'isolated-trail-observer',enforce:'pre',transform(code,id){
      if(id.split('?')[0].replaceAll('\\','/').endsWith('/src/cursor-trail.js')){
        const needle='// Test observation boundary. No production global or per-frame React state.';
        if(!code.includes(needle))throw Error('拖尾观察探针需要更新');
        return code.replace(needle,`globalThis.__trailReview = () => ({count:particles.length,running:!!frame,active,dark,disposed,width,height,ratio,palette,regions,particles:particles.map(p=>({...p}))});`);
      }
    }});
    // The ephemeral frontend port is not in the isolated API's default origin
    // list. Its local proxy uses that API's allowed dev origin for POSTs.
    const vite=await createServer({root,plugins,cacheDir,mode:'localpreview',logLevel:'error',server:{host:'127.0.0.1',port:0,proxy:{'/api':{target:'http://127.0.0.1:'+server.address().port,headers:{Origin:'http://127.0.0.1:5173'}}}}});
    cleanup.push(()=>vite.close());await vite.listen();const base='http://127.0.0.1:'+vite.httpServer.address().port;
    const browser=await chromium.launch({headless,channel:process.env.BLOG_TEST_BROWSER_CHANNEL||'msedge'});cleanup.push(()=>browser.close());
    // A real, small locally encoded PNG. It is served only by the browser fixture.
    const width=360,height=160,raw=Buffer.alloc((width*4+1)*height);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const i=y*(width*4+1)+1+x*4,sun=(x-260)**2+(y-48)**2<29**2,hill=y>107+Math.sin(x/85)*14;
      const rgb=sun?[180,67,46]:hill?[74,93,72]:[229,228,212];raw.set([...rgb,255],i);
    }
    const image=makePng({width,height,raw});
    // Initialize the real existing avatar table through its public local reader,
    // then seed a real PNG in memory. Avoid exercising the unrelated 404 fallback.
    const profile=await fetch('http://127.0.0.1:'+server.address().port+'/api/site-profile');
    if(!profile.ok)throw Error('本地头像fixture初始化失败');
    await db.prepare('INSERT INTO account_avatars(user_id,png,updated_at) VALUES (?,?,?)').run(1,png.toString('base64'),1);
    async function open({width=1440,theme='light',motion='no-preference',intro=false,wallpaper=false,realPet=false,pet=false,hasTouch=false,isMobile=false,deviceScaleFactor=1,ticking=false,realTime=false}={}){
      const context=await browser.newContext({viewport:{width,height:960},reducedMotion:motion,timezoneId:'Asia/Shanghai',hasTouch,isMobile,deviceScaleFactor});
      await context.addInitScript(({theme,intro,pet})=>{if(!localStorage.getItem('blog-theme'))localStorage.setItem('blog-theme',theme);if(!localStorage.getItem('mowu-pet'))localStorage.setItem('mowu-pet',pet?'on':'off');if(!intro)sessionStorage.setItem('mowu-swarm-seen','yes');}, {theme,intro,pet});
      const failures=[],requests=[],environmentNotices=[];
      await context.route('**/*',route=>{
        const url=route.request().url();if(!url.startsWith(base+'/'))return route.abort();
        requests.push(new URL(url).pathname);
        if(url===base+imagePath)return route.fulfill({contentType:'image/png',body:image});
        if(wallpaper&&url===base+'/api/appearance')return route.fulfill({json:{kind:'image',source:imagePath,updatedAt:1}});
        if(new URL(url).pathname==='/pet.html'&&!realPet)return route.fulfill({contentType:'text/html',body:'<!doctype html><title>仅验证开关，不加载外部模型</title>'});
        return route.continue();
      });
      const page=await context.newPage();page.on('pageerror',error=>failures.push(error.message));
      page.on('console',message=>{
        if(message.type()!=='error')return;
        const location=message.location().url;
        // This machine's antivirus injects a remote script into local HTML.
        // Keep blocking all outbound traffic, and record that precise environment
        // error separately. Never filter website/unknown errors or disable AV.
        if(location.startsWith('http://me.kis.v2.scr.kaspersky-labs.com/')&&message.text()==='Failed to load resource: net::ERR_FAILED')environmentNotices.push({kind:'blocked-antivirus-injection',origin:'http://me.kis.v2.scr.kaspersky-labs.com'});
        else failures.push('console: '+message.text()+' ['+location+']');
      });
      page.on('response',response=>{if(response.status()>=400)failures.push('HTTP '+response.status()+': '+new URL(response.url()).pathname);});
      if(!realTime){
        if(ticking)await page.clock.install({time:new Date('2026-11-08T12:00:00+08:00')});
        else await page.clock.setFixedTime(new Date('2026-11-08T12:00:00+08:00'));
      }
      await page.goto(base+'/#/');await page.locator('.article-grid').waitFor();await page.evaluate(()=>document.fonts.ready);
      return {context,page,failures,requests,environmentNotices};
    }
    return {open,close,base,db};
  }catch(error){await close();throw error;}
}
export async function showReviewPage(page,view){
  if(view==='home'){
    await page.getByRole('navigation',{name:'主要导航'}).getByRole('link',{name:'首页',exact:true}).click();
    await page.locator('.hero-card').waitFor();
  }
  if(view==='list'){await page.evaluate(()=>location.hash='/archive');await page.locator('.archive-page').waitFor();}
  if(view==='detail'){
    await page.evaluate(()=>location.hash='/');await page.locator('.article-grid .read-button').first().click();await page.locator('.comment').waitFor();
    await page.locator('.article-body').evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
  }
  if(view==='search'){
    await page.evaluate(()=>location.hash='/search');await page.locator('.site-search input[type=search]').fill('留白');await page.locator('.site-search-result').waitFor();
  }
}
export async function frameSample(page){
  const cdp=await page.context().newCDPSession(page);await cdp.send('Performance.enable');
  const metrics=async()=>Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]));
  try{
    const before=await metrics();
    const frames=await page.evaluate(()=>new Promise(resolve=>{
      const values=[];let last;
      const tick=now=>{if(last!==undefined)values.push(now-last);last=now;if(values.length<120)requestAnimationFrame(tick);else{values.sort((a,b)=>a-b);resolve({median:values[60],p95:values[114],max:values.at(-1),over50ms:values.filter(x=>x>50).length});}};
      requestAnimationFrame(tick);
    }));
    const after=await metrics();return {frames,layoutCount:after.LayoutCount-before.LayoutCount,styleCount:after.RecalcStyleCount-before.RecalcStyleCount,taskMs:(after.TaskDuration-before.TaskDuration)*1000,heapBytes:after.JSHeapUsedSize,nodes:after.Nodes};
  }finally{await cdp.detach();}
}
