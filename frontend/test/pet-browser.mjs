import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ambienceFixture,showReviewPage} from '../scripts/ambience-fixture.mjs';
const ready=async(page,cat)=>{
 await page.locator('.pet-frame').waitFor();
 await page.frameLocator('.pet-frame').locator(`body[data-status=ready][data-model=${cat}]`).waitFor({timeout:30000});
 const frame=page.frames().find(f=>f.url().includes('/pet.html'));
 await frame.locator(`body[data-status=ready][data-model=${cat}]`).waitFor({timeout:30000});
 await frame.waitForFunction(()=>window.__petReviewL2D?._state?.l2d2Model?.live2DMgr?.getModel()?.initialized);
 return frame;
};
const params=frame=>frame.evaluate(()=>Object.fromEntries(window.__petReviewL2D.getParams().map(p=>[p.id.id,p.value])));
const running=frame=>frame.evaluate(()=>window.__petReviewL2D._state.l2d2Model.isDrawStart);
async function pauseAssert(frame){await frame.waitForFunction(()=>!window.__petReviewL2D._state.l2d2Model.isDrawStart);const a=await params(frame);await frame.waitForTimeout(220);assert.deepEqual(await params(frame),a,'暂停时模型参数必须静止');}
async function checkPixels(frame){return frame.evaluate(()=>{
 const engine=window.__petReviewL2D._state.l2d2Model;engine.draw();const gl=engine.gl,w=gl.drawingBufferWidth,h=gl.drawingBufferHeight,data=new Uint8Array(w*h*4);gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,data);
 let pixels=0,brightness=0;for(let i=0;i<data.length;i+=4)if(data[i+3]>200){pixels++;brightness+=(data[i]+data[i+1]+data[i+2])/3;}
 return {pixels,brightness:brightness/pixels};
});}
test('昼夜双生：真实Cubism模型、四宽度、动作与生命周期',async t=>{
 const fixture=await ambienceFixture({petDiagnostics:true});t.after(()=>fixture.close());
 async function check(options,fn){const state=await fixture.open({realPet:true,pet:true,ticking:true,...options});try{await fn(state);assert.deepEqual(state.failures,[]);if(state.environmentNotices.length)console.log('环境阻断记录：'+JSON.stringify(state.environmentNotices));}finally{await state.context.close();}}
 await t.test('四宽度黑白真实像素、布局和移动菜单',async()=>{
  for(const width of [320,390,820,1440])await check({width,hasTouch:width<500},async({page,requests})=>{
   let f=await ready(page,'hijiki');const black=await checkPixels(f);assert.ok(black.pixels>2000);assert.ok(black.brightness<90,JSON.stringify(black));
   assert.equal(requests.some(x=>x.includes('/tororo/')),false,'白天不能预载白猫皮肤');
   const iframe=page.locator('.pet-frame'),identity=await iframe.getAttribute('src');
   await page.getByLabel('主题模式',{exact:true}).selectOption('dark');f=await ready(page,'tororo');const white=await checkPixels(f);
   assert.ok(white.pixels>2000);assert.ok(white.brightness>160,JSON.stringify(white));assert.equal(await iframe.getAttribute('src'),identity,'主题切换复用iframe');assert.equal(await f.locator('canvas').count(),1);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   const box=await iframe.boundingBox();assert.ok(box.x>=0&&box.x+box.width<=width&&box.y>=0&&box.y+box.height<=960);
   await f.getByRole('button',{name:'互动 ♡',exact:true}).click();
   for(const name of ['♡ 摸摸头','魚 喂小鱼','✧ 逗猫玩','☁ 今日心情','⌕ 帮我搜索','☾ 休息一下']){const button=f.getByRole('button',{name,exact:true});await button.scrollIntoViewIfNeeded();assert.equal(await button.evaluate(el=>{const r=el.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight;}),true,name+'不应被裁切');}
  });
 });
 await t.test('原生眨眼、尾巴与待机真实参数随时间变化',async()=>check({},async({page})=>{
  const f=await ready(page,'hijiki');const samples=[];
  for(let i=0;i<35;i++){samples.push(await params(f));await page.waitForTimeout(180);}
  for(const id of ['PARAM_EYE_L_OPEN','PARAM_TAIL','PARAM_ANGLE_X'])assert.ok(Math.max(...samples.map(p=>p[id]))-Math.min(...samples.map(p=>p[id]))>.05,id+'应存在真实变化');
  assert.equal(await f.locator('.cat-bubble').isHidden(),true,'待机不自动刷屏');
 }));
 await t.test('鼠标注视范围、离开复位、点击与键盘动作',async()=>check({},async({page})=>{
  const f=await ready(page,'hijiki'),canvas=f.locator('canvas'),box=await canvas.boundingBox();
  await page.mouse.move(box.x+box.width*.82,box.y+box.height*.35);await page.waitForTimeout(450);
  const drag=()=>f.evaluate(()=>{const d=window.__petReviewL2D._state.l2d2Model.dragMgr;return [d.getX(),d.getY()];});
  let [x,y]=await drag();assert.ok(Math.abs(x)>.03&&Math.abs(x)<=.23&&Math.abs(y)<=.17);
  await page.mouse.move(900,350);await page.waitForTimeout(800);[x,y]=await drag();assert.ok(Math.abs(x)<.01&&Math.abs(y)<.01);
  await f.evaluate(()=>{window.__petActions=[];window.addEventListener('live2d:motionstart',e=>window.__petActions.push(e.detail));});
  await canvas.click({position:{x:box.width*.5,y:box.height*.4}});await f.locator('.cat-bubble:not([hidden])').waitFor();
  await f.waitForFunction(()=>window.__petActions.some(a=>a.group===''));
  await page.waitForTimeout(850);await canvas.focus();await page.keyboard.press('Enter');await f.waitForFunction(()=>window.__petActions.length>=2);
 }));
 await t.test('手机真实触摸与移动手势不误触',async()=>check({width:390,hasTouch:true},async({page})=>{
  const f=await ready(page,'hijiki'),canvas=f.locator('canvas'),box=await canvas.boundingBox();
  await page.touchscreen.tap(box.x+box.width*.5,box.y+box.height*.42);await f.locator('.cat-bubble:not([hidden])').waitFor();
  assert.equal(await canvas.evaluate(el=>getComputedStyle(el).touchAction),'pan-y');
  await f.evaluate(()=>{document.querySelector('.cat-bubble').hidden=true;const c=document.querySelector('canvas');c.dispatchEvent(new PointerEvent('pointerdown',{clientX:70,clientY:70,pointerId:8,pointerType:'touch',bubbles:true}));c.dispatchEvent(new PointerEvent('pointerup',{clientX:70,clientY:150,pointerId:8,pointerType:'touch',bubbles:true}));});assert.equal(await f.locator('.cat-bubble').isHidden(),true);
 }));
 await t.test('收起清除iframe、恢复与路由刷新主题一致',async()=>check({theme:'dark'},async({page})=>{
  await ready(page,'tororo');await page.getByRole('button',{name:'收起看板猫 ×',exact:true}).click();assert.equal(await page.locator('.pet-frame').count(),0);
  await page.getByRole('button',{name:'唤醒看板猫 ✦',exact:true}).click();await ready(page,'tororo');
  for(const view of ['list','detail','search','home']){await showReviewPage(page,view);await ready(page,'tororo');assert.equal(await page.locator('.pet-frame').count(),1);}
  await page.reload();await ready(page,'tororo');
 }));
 await t.test('连续快速切换只展示最终主题且不增加canvas',async()=>check({},async({page})=>{
  await ready(page,'hijiki');for(const theme of ['dark','light','dark','light','dark'])await page.getByLabel('主题模式',{exact:true}).selectOption(theme);
  const f=await ready(page,'tororo');await page.waitForTimeout(700);assert.equal(await f.locator('body').getAttribute('data-model'),'tororo');assert.equal(await f.locator('canvas').count(),1);
 }));
 await t.test('睡眠、夜间自动休息与唤醒停止和恢复渲染',async()=>check({},async({page})=>{
  const f=await ready(page,'hijiki');await f.getByRole('button',{name:'互动 ♡',exact:true}).click();await f.getByRole('button',{name:'☾ 休息一下',exact:true}).click();await pauseAssert(f);
  assert.equal((await params(f)).PARAM_EYE_L_OPEN,0);await page.waitForTimeout(850);await f.getByRole('button',{name:'☀ 叫醒小猫',exact:true}).click();assert.equal(await running(f),true);
  await page.clock.setSystemTime(new Date('2026-11-08T19:00:00+08:00'));await f.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await pauseAssert(f);
  await page.waitForTimeout(850);await f.getByRole('button',{name:'☀ 叫醒小猫',exact:true}).click();assert.equal(await running(f),true);
 }));
 await t.test('页面隐藏恢复和减少动态效果真实停止渲染',async()=>check({},async({page})=>{
  const f=await ready(page,'hijiki');
  // Headless browser visibility override exercises the real event handler;
  // it is a simulation of browser lifecycle, not a physical background tab.
  await f.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});await pauseAssert(f);
  await f.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});assert.equal(await running(f),true);
  await page.emulateMedia({reducedMotion:'reduce'});await pauseAssert(f);
  await page.getByLabel('主题模式',{exact:true}).selectOption('dark');await ready(page,'tororo');await pauseAssert(f);
  await f.getByRole('button',{name:'互动 ♡',exact:true}).click();await f.getByRole('button',{name:'♡ 摸摸头',exact:true}).click();await f.locator('.cat-bubble:not([hidden])').waitFor();await pauseAssert(f);
  await page.emulateMedia({reducedMotion:'no-preference'});await f.waitForFunction(()=>window.__petReviewL2D._state.l2d2Model.isDrawStart);
 }));
 await t.test('现有自动主题跨6点18点切换猫咪，减少动态效果首次加载静止',async()=>{
  await check({theme:'auto'},async({page})=>{
   let f=await ready(page,'hijiki');
   await page.clock.setSystemTime(new Date('2026-11-08T18:01:00+08:00'));
   await page.evaluate(()=>window.dispatchEvent(new Event('focus')));f=await ready(page,'tororo');
   await f.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await pauseAssert(f);
   await page.clock.setSystemTime(new Date('2026-11-09T06:01:00+08:00'));
   await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await ready(page,'hijiki');
   await f.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));assert.equal(await running(f),true);
  });
  await check({motion:'reduce'},async({page})=>{const f=await ready(page,'hijiki');await pauseAssert(f);assert.ok((await checkPixels(f)).pixels>2000);});
 });
 await t.test('现有搜索、投喂、玩耍与权限页面隐藏仍可用',async()=>check({},async({page})=>{
  let f=await ready(page,'hijiki');await f.getByRole('button',{name:'互动 ♡',exact:true}).click();
  for(const name of ['魚 喂小鱼','✧ 逗猫玩','☁ 今日心情']){await f.getByRole('button',{name,exact:true}).click();await f.locator('.cat-bubble:not([hidden])').waitFor();await page.waitForTimeout(850);}
  await f.getByRole('button',{name:'⌕ 帮我搜索',exact:true}).click();await page.locator('.site-search').waitFor();assert.ok(page.url().endsWith('#/search'));
  await page.evaluate(()=>location.hash='/settings');await page.waitForTimeout(250);assert.equal(await page.locator('.pet-frame').count(),0);
 }));
 await t.test('模型网络异常真实回退，主页仍可读且可重试',async()=>{
  const state=await fixture.open({realPet:true,pet:false,ticking:true});try{
   const {page,context}=state;await context.route('**/models/twin-cats/**/model.json',route=>route.abort('failed'));
   await page.getByRole('button',{name:'唤醒看板猫 ✦',exact:true}).click();await page.locator('.pet-error').waitFor({timeout:25000});assert.ok(await page.locator('.hero-copy h1').isVisible());
   await context.unroute('**/models/twin-cats/**/model.json');await page.getByRole('button',{name:'收起看板猫 ×',exact:true}).click();await page.getByRole('button',{name:'唤醒看板猫 ✦',exact:true}).click();await ready(page,'hijiki');assert.equal(await page.locator('.pet-error').count(),0);
   assert.ok(state.failures.every(x=>/Failed to load resource|Failed to fetch|net::ERR_FAILED/.test(x)),JSON.stringify(state.failures));
  }finally{await state.context.close();}
 });
});
