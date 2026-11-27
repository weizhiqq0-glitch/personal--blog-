import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { mkdtemp, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname, basename } from 'node:path';
import { createServer } from 'vite';
const {chromium}=await import(process.env.BLOG_TEST_PLAYWRIGHT_MODULE||'playwright');

test('移动端快捷控件、安全区域与搜索回归（仅本地接口fixture）',async t=>{
  const cleanup=[];t.after(async()=>{for(const close of cleanup.reverse())await close();});
  const cacheRoot=resolve(tmpdir()),cacheDir=await mkdtemp(join(cacheRoot,'mowu-mobile-controls-'));
  cleanup.push(()=>{if(dirname(resolve(cacheDir))!==cacheRoot||!basename(cacheDir).startsWith('mowu-mobile-controls-'))throw Error('缓存路径异常');return rm(cacheDir,{recursive:true,force:true});});
  const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),cacheDir,mode:'localpreview',logLevel:'error',server:{host:'127.0.0.1',port:0}});
  cleanup.push(()=>vite.close());await vite.listen();const base='http://127.0.0.1:'+vite.httpServer.address().port;
  const browser=await chromium.launch({headless:true,channel:process.env.BLOG_TEST_BROWSER_CHANNEL||'msedge'});cleanup.push(()=>browser.close());
  const article={id:1,title:'移动端检索'+('LongUnbrokenTitle'.repeat(4)),summary:'中文摘要与LongUnbrokenWord'.repeat(10),content:('正文需要始终可以滚动阅读。\n\n').repeat(25),tags:['生活'],author:'mowu',created_at:'2026-01-01',comment_count:1};
  const fixtures={'/api/articles':[article],'/api/articles/1':article,'/api/articles/1/comments':[{id:1,user_id:1,username:'测试用户',role:'user',content:'评论最后一行必须可以滚动到控件上方。',created_at:'2026-01-01'}],'/api/stats':{articles:1,users:1,comments:1},'/api/site-profile':{username:'mowu'},'/api/appearance':{kind:'',source:''}};
  const errors=[];
  async function shot(page,name){
    if(!process.env.BLOG_MOBILE_CONTROL_SCREENSHOT_DIR)return;
    const output=resolve(process.env.BLOG_MOBILE_CONTROL_SCREENSHOT_DIR);await mkdir(output,{recursive:true});
    await page.screenshot({path:join(output,name+'.png'),animations:'disabled',caret:'hide',style:'.site-status { visibility:hidden!important; }'});
  }
  async function open(width,safe=false){
    const context=await browser.newContext({viewport:{width,height:844},reducedMotion:'reduce'});cleanup.push(()=>context.close());
    await context.addInitScript(()=>{localStorage.setItem('blog-theme','light');localStorage.setItem('mowu-pet','off');});
    let failSearch=false;
    await context.route('**/*',route=>{
      const url=new URL(route.request().url());if(url.origin!==base)return route.abort();
      if(url.pathname==='/pet.html')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>仅测试控件容器</title>'});
      if(url.pathname==='/api/search')return route.fulfill(failSearch?{status:503,json:{error:'隔离故障：请重试'}}:{json:{articles:[article],content:[]}});
      if(url.pathname.startsWith('/api/'))return route.fulfill({status:url.pathname in fixtures?200:404,json:fixtures[url.pathname]||{error:'测试中未启用此服务'}});
      return route.continue();
    });
    const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
    if(safe){const cdp=await context.newCDPSession(page);await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets:{top:24,left:12,right:12,bottom:34}});}
    await page.goto(base);await page.locator('.article-grid').waitFor();
    return {page,fail:value=>{failSearch=value;}};
  }
  async function controls(page){return page.locator('.settings-dock-toggle,.wheel-launcher,.pet-toggle').evaluateAll(elements=>elements.map(el=>{const r=el.getBoundingClientRect();return{left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height};}));}
  async function visibleAboveDock(page,locator){
    await locator.evaluate(el=>el.scrollIntoView({block:'end',behavior:'instant'}));const box=await locator.boundingBox();
    assert.ok(box.y+box.height<=Math.min(...(await controls(page)).map(c=>c.top))-8,'内容/按钮应能滚动到快捷栏上方');
    assert.equal(await locator.evaluate(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));}),true,'交互目标不能被覆盖');
  }
  await t.test('320/390安全区、44px触摸目标、评论和页尾可达，原开关仍能操作',async()=>{
    for(const width of [320,390]){
      const {page}=await open(width,true),buttons=await controls(page);
      assert.equal(buttons.length,3);
      for(const b of buttons){assert.ok(b.width>=44&&b.height>=44);assert.ok(b.left>=12&&b.right<=width-12);assert.ok(b.bottom<=844-34);}
      assert.ok(buttons.every(a=>buttons.every(b=>a===b||a.right<=b.left||b.right<=a.left||a.bottom<=b.top||b.bottom<=a.top)));
      assert.equal(await page.locator('.wheel-launcher span').evaluate(el=>{const r=el.getBoundingClientRect(),b=el.parentElement.getBoundingClientRect();return r.top>=b.top&&r.bottom<=b.bottom;}),true,'导航标签不能被按钮裁切');
      await visibleAboveDock(page,page.locator('.article-grid .read-button').first());await page.locator('.article-grid .read-button').first().click();await page.locator('.comment').waitFor();
      await visibleAboveDock(page,page.locator('.comment p').last());await visibleAboveDock(page,page.locator('.footer-top'));
      await page.getByRole('button',{name:'展开用户设置',exact:true}).click();await page.locator('.settings-overlay[open]').waitFor();if(width===390)await shot(page,'390-settings-safe');await page.keyboard.press('Escape');
      await page.getByRole('button',{name:'打开圆盘导航',exact:true}).click();await page.locator('.wheel-dialog[open]').waitFor();if(width===390)await shot(page,'390-navigation-safe');await page.keyboard.press('Escape');
      await page.getByRole('button',{name:'唤醒看板猫 ✦',exact:true}).click();await page.locator('.pet-frame').waitFor();await page.getByRole('button',{name:'收起看板猫 ×',exact:true}).click();assert.equal(await page.locator('.pet-frame').count(),0);
      if(width===390){
        await page.goto(base);await page.locator('.article-grid').waitFor();
        await page.getByLabel('主题模式',{exact:true}).selectOption('dark');await page.locator('.journal.dark').waitFor();
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
        await shot(page,'390-dark-safe');
      }
    }
  });
  await t.test('320/390搜索上下排列、长标题不溢出，失败后重试恢复',async()=>{
    for(const width of [320,390]){
      const {page,fail}=await open(width);await page.getByRole('link',{name:'搜索',exact:true}).first().click();
      await page.locator('.site-search input[type=search]').fill('头像');await page.locator('.site-search-result').waitFor();
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      const stacked=await page.locator('.search-workspace').evaluate(el=>{const[a,b]=[...el.children].map(e=>e.getBoundingClientRect());return a.bottom<=b.top||b.bottom<=a.top;});assert.equal(stacked,true);
      if(width===320)assert.equal(await page.locator('.search-shortcuts').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),1);
      fail(true);await page.locator('.site-search input[type=search]').fill('故障');const retry=page.getByRole('button',{name:'重新搜索',exact:true});await retry.waitFor();await visibleAboveDock(page,retry);
      fail(false);await retry.click();await page.locator('.site-search-result').waitFor();assert.equal(await retry.count(),0);
    }
  });
  await t.test('短视口及模拟软键盘收缩后，输入框和控件可见',async()=>{
    const {page}=await open(390,true);await page.getByRole('link',{name:'搜索',exact:true}).first().click();
    await page.setViewportSize({width:390,height:420});const input=page.locator('.site-search input[type=search]');await input.fill('生活');await input.focus();await visibleAboveDock(page,input);
    const buttons=await controls(page);assert.ok(buttons.every(b=>b.top>=0&&b.bottom<=420-34));
    await page.getByRole('button',{name:'唤醒看板猫 ✦',exact:true}).click();const frame=await page.locator('.pet-frame').boundingBox();assert.ok(frame.y>=24&&frame.y+frame.height<=Math.min(...buttons.map(b=>b.top)));
    await page.getByRole('button',{name:'收起看板猫 ×',exact:true}).click();
  });
  await t.test('820和桌面保留双栏搜索及原悬浮位置',async()=>{
    for(const width of [820,1440]){
      const {page}=await open(width);await page.getByRole('link',{name:'搜索',exact:true}).first().click();await page.locator('.search-workspace').waitFor();
      assert.equal(await page.locator('.search-workspace').evaluate(el=>getComputedStyle(el).display),'grid');
      const settings=await page.locator('.settings-dock-toggle').boundingBox();assert.ok(Math.abs(settings.y-844*.46)<1);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    }
    assert.deepEqual(errors,[]);
  });
});
