import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ambienceFixture,showReviewPage} from '../scripts/ambience-fixture.mjs';
const state=page=>page.evaluate(()=>window.__trailReview());
const waitEmpty=page=>page.waitForFunction(()=>!window.__trailReview().running&&window.__trailReview().count===0);
const pixels=page=>page.locator('.cursor-trail').evaluate(c=>{
 const data=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;const sum=[0,0,0];
 for(let i=0;i<data.length;i+=4)if(data[i+3]>10){n++;for(let j=0;j<3;j++)sum[j]+=data[i+j];}
 return {n,rgb:sum.map(x=>x/n)};
});
async function move(page,{steps=12,delay=27,x=900,y=225,spacing=12}={}){
 for(let i=0;i<steps;i++){await page.mouse.move(x+i*spacing,y+Math.sin(i/2)*12);if(delay)await page.waitForTimeout(delay);}
}
test('昼夜鼠标微尘：真实页面、粒子边界和生命周期',async t=>{
 const fixture=await ambienceFixture({trailDiagnostics:true,petDiagnostics:true});t.after(()=>fixture.close());
 async function check(options,fn){const s=await fixture.open({realTime:true,...options});try{await fn(s);assert.deepEqual(s.failures,[]);if(s.environmentNotices.length)console.log('环境注入已隔离：'+s.environmentNotices.length);}finally{await s.context.close();}}
 await t.test('真实Canvas日间暖色夜间冷色、停止清空且不重复画布',async()=>check({},async({page})=>{
  for(const theme of ['light','dark']){
   await page.getByLabel('主题模式',{exact:true}).selectOption(theme);await waitEmpty(page);await move(page);
   assert.equal(await page.locator('.cursor-trail').count(),1);const s=await state(page);assert.ok(s.count>0&&s.count<=32);assert.equal(s.running,true);
   const p=await pixels(page);assert.ok(p.n>10,JSON.stringify(p));assert.ok(theme==='light'?p.rgb[0]>p.rgb[2]:p.rgb[2]>p.rgb[0],JSON.stringify(p));
   await waitEmpty(page);assert.equal((await pixels(page)).n,0);
  }
 }));
 await t.test('快速移动、事件节流、距离过滤与650ms寿命上限',async()=>check({},async({page})=>{
  await page.mouse.move(460,225);await page.waitForTimeout(40);await page.mouse.move(461,225);const before=await state(page);assert.ok(before.count<=1);
  const storm=await page.evaluate(()=>{const el=document.querySelector('.hero-card');for(let i=0;i<300;i++)el.dispatchEvent(new PointerEvent('pointermove',{pointerType:'mouse',clientX:450+i%150,clientY:225,bubbles:true}));return window.__trailReview();});assert.ok(storm.count<=4,'同一帧高频事件应节流');
  let peak=0;for(let i=0;i<50;i++){await page.mouse.move(i%2?850:450,220+i%8);await page.waitForTimeout(26);peak=Math.max(peak,(await state(page)).count);}
  assert.ok(peak>8&&peak<=32,peak);assert.ok((await state(page)).particles.every(p=>p.life>=350&&p.life<=650));await page.waitForTimeout(750);assert.equal((await state(page)).running,false);assert.equal((await state(page)).count,0);
 }));
 await t.test('主题切换中的已有粒子渐变而非清空，路由复用单画布',async()=>check({},async({page})=>{
  await move(page,{steps:5});const previous=await state(page);
  await page.evaluate(()=>{const select=document.querySelector('[aria-label="主题模式"]');select.value='dark';select.dispatchEvent(new Event('change',{bubbles:true}));});
  const next=await state(page);assert.ok(next.count>0);assert.ok(next.palette[0][0]>147&&next.palette[0][0]<=previous.palette[0][0]);
  await page.waitForTimeout(160);assert.equal((await state(page)).dark,true);
  for(const view of ['list','detail','search','home']){await showReviewPage(page,view);assert.equal(await page.locator('.cursor-trail').count(),1);}
 }));
 await t.test('正文按钮图片保护、拖选、点击、输入与滚动不受阻',async()=>check({},async({page})=>{
  assert.equal(await page.locator('.cursor-trail').evaluate(c=>getComputedStyle(c).pointerEvents),'none');
  assert.equal(await page.locator('.cursor-trail').evaluate(c=>getComputedStyle(c).zIndex),'-1');
  const h=page.locator('.hero-copy h1');await h.hover();await page.mouse.move(210,350);assert.equal((await pixels(page)).n,0);
  const box=await h.boundingBox();await page.mouse.move(box.x+12,box.y+30);await page.mouse.down();await page.mouse.move(box.x+200,box.y+30,{steps:10});await page.mouse.up();assert.ok(await page.evaluate(()=>getSelection().toString().length>0));await waitEmpty(page);
  await page.getByRole('link',{name:'搜索',exact:true}).first().click();await page.locator('.site-search input').fill('留白');await page.locator('.site-search-result').waitFor();assert.equal(await page.locator('.site-search input').inputValue(),'留白');
  await showReviewPage(page,'home');await move(page);await page.mouse.wheel(0,300);await waitEmpty(page);assert.ok(await page.evaluate(()=>scrollY)>0);
  await showReviewPage(page,'detail');const safe=await page.locator('.article-body').evaluate(el=>{const r=el.getBoundingClientRect();el.dispatchEvent(new PointerEvent('pointermove',{clientX:r.left+20,clientY:r.top+20,pointerType:'mouse',bubbles:true}));return window.__trailReview().count;});assert.equal(safe,0);
 }));
 await t.test('四宽度、触摸设备禁用与DPR像素预算',async()=>{
  for(const width of [320,390,820,1440])await check({width,hasTouch:width<500,isMobile:width<500,deviceScaleFactor:3},async({page})=>{
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   const fine=await page.evaluate(()=>matchMedia('(pointer:fine) and (hover:hover)').matches);
   const c=await page.locator('.cursor-trail').evaluate(el=>({w:el.width,h:el.height,visible:getComputedStyle(el).display}));
   if(width<500){assert.equal(fine,false);assert.equal(c.w*c.h,1);assert.equal(c.visible,'none');await page.touchscreen.tap(35,230);await page.evaluate(()=>window.dispatchEvent(new PointerEvent('pointermove',{pointerType:'touch',clientX:50,clientY:240})));assert.equal((await state(page)).count,0);}
   else {assert.equal(fine,true);assert.ok(c.w*c.h<=3_000_000);assert.ok(c.w/width<=1.5);await move(page,{x:width/2,spacing:4});assert.ok((await state(page)).count>0);}
  });
 });
 await t.test('减少动态效果立即释放、后台清空恢复与卸载停止',async()=>check({},async({page})=>{
  await move(page);assert.equal((await state(page)).running,true);
  await page.emulateMedia({reducedMotion:'reduce'});await page.waitForFunction(()=>document.querySelector('.cursor-trail').width===1);await waitEmpty(page);assert.equal(await page.locator('.cursor-trail').evaluate(el=>el.width*el.height),1);await move(page);assert.equal((await state(page)).count,0);
  await page.emulateMedia({reducedMotion:'no-preference'});await page.waitForFunction(()=>document.querySelector('.cursor-trail').width>1);await move(page);assert.ok((await state(page)).count>0);
  await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});await waitEmpty(page);await move(page);assert.equal((await state(page)).count,0);
  await page.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});await move(page);assert.ok((await state(page)).count>0);
  await page.evaluate(()=>location.hash='/management');await page.waitForFunction(()=>window.__trailReview().disposed);assert.equal(await page.locator('.cursor-trail').count(),0);assert.equal((await state(page)).running,false);
  await page.evaluate(()=>location.hash='/');await page.locator('.hero-card').waitFor();await move(page);assert.equal(await page.locator('.cursor-trail').count(),1);assert.ok((await state(page)).count>0);
 }));
 await t.test('与真实黑白猫注视及花瓣流星共存，iframe不被拦截',async()=>check({pet:true,realPet:true},async({page})=>{
  for(const [theme,cat]of[['light','hijiki'],['dark','tororo']]){
   await page.getByLabel('主题模式',{exact:true}).selectOption(theme);await page.frameLocator('.pet-frame').locator(`body[data-status=ready][data-model=${cat}]`).waitFor({timeout:30000});
   const f=page.frames().find(f=>f.url().includes('pet.html'));
   if(await f.locator('body').getAttribute('data-paused')==='true'){await f.getByRole('button',{name:'互动 ♡',exact:true}).click();await f.getByRole('button',{name:'☀ 叫醒小猫',exact:true}).click();await f.getByRole('button',{name:'互动 ♡',exact:true}).click();}
   await move(page);assert.ok((await state(page)).count>0);
   assert.equal(await page.locator('.journal-ambience').getAttribute('data-night'),String(theme==='dark'));
   const box=await f.locator('canvas').boundingBox();await page.mouse.move(box.x+box.width*.75,box.y+box.height*.38);await page.waitForTimeout(450);
   assert.ok(await f.evaluate(()=>Math.abs(window.__petReviewL2D._state.l2d2Model.dragMgr.getX())>.03));
   await f.locator('canvas').click({position:{x:box.width*.5,y:box.height*.4}});await f.locator('.cat-bubble:not([hidden])').waitFor();assert.equal(await page.locator('.cursor-trail').count(),1);
  }
 }));
 await t.test('Swarm开场期间禁用；无Canvas支持时正文正常显示',async()=>{
  await check({intro:true},async({page})=>{await page.locator('.swarm-intro').waitFor();await move(page);assert.equal((await state(page)).count,0);await page.getByRole('button',{name:'跳过动画 ↗',exact:true}).click();await page.waitForFunction(()=>window.__trailReview().active);await move(page);assert.ok((await state(page)).count>0);});
  await check({},async({page,context})=>{await context.addInitScript(()=>{const get=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(...args){return this.classList.contains('cursor-trail')?null:get.apply(this,args);};});await page.reload();await page.locator('.hero-card').waitFor();assert.equal(await page.locator('.cursor-trail').count(),1);await page.getByRole('link',{name:'搜索',exact:true}).first().click();await page.locator('.site-search').waitFor();});
 });
});
