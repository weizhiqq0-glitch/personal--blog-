import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {ambienceFixture,showReviewPage,frameSample} from '../scripts/ambience-fixture.mjs';
const out=process.env.MOWU_UNIFIED_EVIDENCE;
if(!out)throw Error('Set MOWU_UNIFIED_EVIDENCE to an external evidence directory');
await mkdir(join(out,'screenshots'),{recursive:true});
test('统一改版：真实Edge、隔离本地API与页面',async t=>{
 const f=await ambienceFixture();t.after(()=>f.close());
 const shot=(page,name)=>page.screenshot({path:join(out,'screenshots',name+'.png'),fullPage:true});
 async function run(options,fn){const s=await f.open(options);try{await fn(s);assert.deepEqual(s.failures,[]);}finally{await s.context.close();}}
 await t.test('日夜PC和窄屏、头像菜单、实际设置弹窗和历史同源图',async()=>{
  for(const width of [1440,1920,390])for(const theme of ['light','dark'])await run({width,theme},async({page})=>{
   await page.waitForTimeout(500);assert.ok(await page.locator('.sun-cycle').count());
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await shot(page,`home-${width}-${theme}`);
   const trigger=page.getByRole('button',{name:'打开头像菜单',exact:true});await trigger.click();
   assert.equal(await page.getByRole('menuitem',{name:'登录',exact:true}).evaluate(el=>el===document.activeElement),true);
   await page.keyboard.press('End');await page.keyboard.press('Enter');await page.locator('.settings-overlay[open]').waitFor();
   await shot(page,`settings-${width}-${theme}`);await page.keyboard.press('Escape');await page.locator('.settings-overlay').waitFor({state:'detached'});
   assert.equal(await trigger.evaluate(el=>el===document.activeElement),true);
   await page.evaluate(()=>location.hash='/history');await page.locator('.history-page').waitFor();
   assert.equal(await page.locator('.history-node').count(),8);await page.locator('.history-node').nth(3).click();
   await page.locator('.history-detail img').first().evaluate(img=>img.decode());await shot(page,`history-${width}-${theme}`);
   const title=await page.locator('.history-detail h2').textContent();
   await page.getByLabel('主题模式',{exact:true}).selectOption(theme==='light'?'dark':'light');assert.equal(await page.locator('.history-detail h2').textContent(),title);
   await page.locator('.history-detail').focus();await page.keyboard.press('Escape');assert.equal(await page.locator('.history-detail').count(),0);
   await showReviewPage(page,'detail');await shot(page,`reading-${width}-${theme}`);
  });
 });
 await t.test('动效展厅显式生命周期与真实偏好不变',async()=>run({},async({page})=>{
  const prefs=await page.evaluate(()=>localStorage.getItem('blog-theme'));
  await page.evaluate(()=>location.hash='/experience');await page.locator('.experience-picker').waitFor();
  assert.equal(await page.locator('.experience-thumbnail').count(),1);
  for(const name of ['现行动效 · 太阳与黑洞','现行动效 · 樱花边缘','标志 · 眼睛星星','经典实验 · 光标与内容入场']){
   await page.getByRole('button',{name,exact:true}).click();await page.getByRole('button',{name:'预览',exact:true}).click();
   assert.equal(await page.locator('.experience-stage[data-running=true]').count(),1);
   await page.getByRole('button',{name:'停止',exact:true}).click();assert.equal(await page.locator('.experience-thumbnail').count(),1);
  }
  assert.equal(await page.evaluate(()=>localStorage.getItem('blog-theme')),prefs);await shot(page,'gallery-stopped');
 }));
 await t.test('自动边界、手动、刷新、后台恢复与favicon静态阶段',async()=>run({theme:'auto'},async({page})=>{
  const cases=[['2026-11-08T05:59:58+08:00','night'],['2026-11-08T06:00:00+08:00','sunrise'],['2026-11-08T06:00:04+08:00','sunrise'],['2026-11-08T06:00:10+08:00','day'],['2026-11-08T17:59:58+08:00','day'],['2026-11-08T18:00:00+08:00','sunset'],['2026-11-08T18:00:04+08:00','sunset'],['2026-11-08T18:00:10+08:00','night'],['2026-11-08T23:59:59+08:00','night'],['2026-11-09T00:00:01+08:00','night']];
  for(const [time,phase] of cases){await page.clock.setFixedTime(new Date(time));await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await page.waitForTimeout(100);assert.equal(await page.locator('.hero-card .sun-cycle').getAttribute('data-phase'),phase);await shot(page,'boundary-'+time.replaceAll(/[^0-9]/g,''));}
  assert.equal(await page.locator('link[rel=icon][sizes="16x16"]').getAttribute('href').then(v=>v.includes('scene-icons')),true);
  await page.getByLabel('主题模式',{exact:true}).selectOption('light');await page.clock.setFixedTime(new Date('2026-11-09T23:00:00+08:00'));await page.evaluate(()=>window.dispatchEvent(new Event('focus')));assert.equal(await page.locator('.hero-card .sun-cycle').getAttribute('data-phase'),'day');
  await page.reload();await page.locator('.journal:not(.dark)').waitFor();
  await page.getByLabel('主题模式',{exact:true}).selectOption('auto');
  await page.evaluate(()=>{Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'));});
  assert.equal(await page.locator('.hero-card .sun-cycle').getAttribute('data-paused'),'true');
  await page.clock.setFixedTime(new Date('2026-11-10T12:00:00+08:00'));await page.evaluate(()=>{Object.defineProperty(document,'hidden',{value:false,configurable:true});document.dispatchEvent(new Event('visibilitychange'));});
  assert.equal(await page.locator('.hero-card .sun-cycle').getAttribute('data-phase'),'day');
 }));
 await t.test('自然结束与跳过开场进入同一场景',async()=>{
  for(const skip of [false,true])await run({intro:true,theme:'dark'},async({page})=>{
   if(skip)await page.getByRole('button',{name:'跳过动画 ↗',exact:true}).click();
   await page.locator('.swarm-intro').waitFor({state:'detached'});assert.equal(await page.locator('.hero-card .sun-cycle').getAttribute('data-phase'),'night');await shot(page,skip?'intro-skipped':'intro-natural');
  });
 });
 await t.test('日出与日落连续帧：时钟自然推进、不补播及锚点交接',async()=>{
  for(const [label,date]of [['sunrise','2026-11-09T05:59:58+08:00'],['sunset','2026-11-09T17:59:58+08:00']])await run({theme:'auto',ticking:true},async({page})=>{
   await page.clock.setSystemTime(new Date(date));await page.evaluate(()=>window.dispatchEvent(new Event('focus')));const frames=[];
   for(let i=0;i<=28;i++){if(i)await page.clock.runFor(500);await page.screenshot({path:join(out,'screenshots',`${label}-frame-${String(i).padStart(2,'0')}.png`)});frames.push(await page.locator('.hero-card .sun-cycle').evaluate(el=>({phase:el.dataset.phase,p:el.style.getPropertyValue('--transfer-p'),sun:el.querySelector('.cycle-sun').getAttribute('opacity'),hole:el.querySelector('.cycle-hole').getAttribute('opacity'),transfer:document.querySelector('.scene-transfer')?.dataset.step||null})));}
   assert.ok(frames.some(v=>v.phase===label));assert.equal(frames.at(-1).phase,label==='sunrise'?'day':'night');if(label==='sunrise')assert.ok(frames.some(v=>v.transfer==='star-to-seed')&&frames.some(v=>v.transfer==='seed-to-sun'));await writeFile(join(out,label+'-frames.json'),JSON.stringify(frames,null,2));
  });
 });
 await t.test('已登录头像、细粒度后台及角色默认确认取消不写入',async()=>{
  const {tokenHash}=createRequire(import.meta.url)('../../backend/security');
  await f.db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(tokenHash('unified-owner'),1,Date.now()+600000);
  await run({},async({page})=>{
   await page.evaluate(()=>sessionStorage.setItem('blog-token','unified-owner'));await page.reload();await page.getByRole('button',{name:'打开头像菜单'}).click();await page.getByRole('menuitem',{name:'我的设置',exact:true}).waitFor();await page.getByRole('menuitem',{name:'我的设置',exact:true}).click();await page.locator('.settings-overlay[open]').waitFor();await shot(page,'settings-signed-owner');await page.keyboard.press('Escape');await page.locator('.settings-overlay').waitFor({state:'detached'});
   await page.evaluate(()=>location.hash='/admin/permissions');await page.getByRole('heading',{name:'角色默认与授权记录'}).waitFor();const row=page.locator('.admin-role-policy .permission-row').filter({hasText:'创建文章'}).first();await row.locator('select').selectOption('false');
   let writes=0;page.on('request',r=>{if(r.method()==='PUT'&&r.url().includes('/management/authorization/admin'))writes++;});
   page.once('dialog',d=>{assert.ok(d.message().includes('创建文章：继承原角色映射 → 拒绝'));d.dismiss();});await page.getByRole('button',{name:'确认保存角色默认',exact:true}).click();assert.equal(writes,0);
   await shot(page,'authorization-owner');
   page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'确认保存角色默认',exact:true}).click();await page.waitForResponse(r=>r.url().includes('/management/authorization/admin')&&r.request().method()==='PUT');assert.equal(writes,1);
   await row.locator('select').waitFor();assert.equal(await row.locator('select').inputValue(),'false');
  });
 });
 await t.test('减少动态：静态树木保留，飞行和持续动画停止',async()=>run({motion:'reduce',theme:'light',pet:true},async({page})=>{
  assert.equal(await page.locator('.ambience-day .sakura-edges').isVisible(),true);assert.equal(await page.locator('.scene-transfer').count(),0);
  const running=await page.locator('.journal-ambience').evaluate(el=>el.getAnimations({subtree:true}).filter(a=>a.playState==='running').length);assert.equal(running,0);await shot(page,'reduced-static-day');
 }));
 await t.test('低档、导航键盘、滚出视口和手动天气不自动定位',async()=>run({theme:'dark',pet:true},async({page,requests})=>{
  await page.getByRole('button',{name:'打开圆盘导航',exact:true}).click();await page.locator('.wheel-dialog[open]').waitFor();
  assert.equal(await page.locator('.star-navigation').evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');await shot(page,'transparent-navigation');await page.keyboard.press('Tab');await page.keyboard.press('Enter');await page.locator('.wheel-dialog').waitFor({state:'detached'});
  await page.evaluate(()=>location.hash='/');await page.locator('.hero-card').waitFor();
  await page.locator('.site-status').scrollIntoViewIfNeeded();await page.waitForTimeout(150);assert.equal(await page.locator('.hero-card .sun-cycle').getAttribute('data-paused'),'true');
  assert.ok(!requests.some(u=>u.includes('open-meteo')));
  await page.getByText('不定位，手动选择城市',{exact:true}).click();assert.equal(await page.getByLabel('天气城市').inputValue(),'北京');
  await page.getByRole('button',{name:'打开头像菜单',exact:true}).click();await page.getByRole('menuitem',{name:'外观设置',exact:true}).click();await page.getByLabel('场景质量',{exact:true}).selectOption('low');await page.keyboard.press('Escape');await page.locator('.settings-overlay').waitFor({state:'detached'});
  assert.equal(await page.locator('.journal').getAttribute('data-scene-quality'),'low');assert.equal(await page.locator('.hero-card .sun-cycle').getAttribute('data-paused'),'true');await page.reload();assert.equal(await page.locator('.journal').getAttribute('data-scene-quality'),'low');
 }));
 await t.test('代表帧耗时采样（真实时钟）',async()=>run({realTime:true,theme:'dark'},async({page})=>{
  const sample=await frameSample(page);await page.mouse.move(300,400);await page.mouse.move(900,600,{steps:25});const peak=await frameSample(page);await writeFile(join(out,'performance-current.json'),JSON.stringify({environment:'Windows Edge headless, local Vite dev + in-memory SQLite, 1440x960; not physical device',sample,peak},null,2));
 }));
 await t.test('后台总入口拒绝与个人工具拒绝：前端不发受限请求',async()=>{
  const {tokenHash}=createRequire(import.meta.url)('../../backend/security');
  for(const [id,role,permissions]of [[2,'admin',{'admin.access':false}],[3,'user',{'personal.notes':false}]]){
   await f.db.prepare('INSERT INTO users(id,username,password_hash,role,verified_at,permissions) VALUES (?,?,?,?,?,?)').run(id,'limited'+id,'isolated',role,'yes',JSON.stringify(permissions));await f.db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(tokenHash('unified-limited-'+id),id,Date.now()+600000);await f.db.prepare('INSERT INTO account_avatars(user_id,png,updated_at) SELECT ?,png,1 FROM account_avatars WHERE user_id=1').run(id);
   await run({},async({page})=>{await page.evaluate(id=>sessionStorage.setItem('blog-token','unified-limited-'+id),id);await page.reload();await page.getByRole('button',{name:'打开头像菜单'}).click();await page.getByRole('menuitem',{name:'我的设置',exact:true}).waitFor();assert.equal(await page.getByRole('menuitem',{name:'管理后台',exact:true}).count(),0);await page.keyboard.press('Escape');
    if(id===2){await page.evaluate(()=>location.hash='/admin');await page.getByText('当前账号尚未验证，或没有后台管理权限。',{exact:true}).waitFor();}
    else{let requests=0;page.on('request',r=>{if(r.url().includes('/api/personal/notes'))requests++;});await page.evaluate(()=>location.hash='/tools/notes');await page.getByText('当前账号未获此工具权限，已有个人数据保持保留。',{exact:true}).waitFor();assert.equal(requests,0);}
   });
  }
 });
});
