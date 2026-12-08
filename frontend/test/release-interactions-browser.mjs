import {test} from 'node:test';
import assert from 'node:assert/strict';
import {writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {ambienceFixture} from '../scripts/ambience-fixture.mjs';

test('发布前交互：真实路由、弹窗、标签与主题',async t=>{
 const out=process.env.MOWU_INTERACTION_OUT;assert.ok(out);await mkdir(join(out,'visual'),{recursive:true});const fixture=await ambienceFixture();t.after(()=>fixture.close());const findings=[];
 async function check(width,fn){const s=await fixture.open({width,motion:'no-preference',realTime:true});try{await fn(s.page);assert.deepEqual(s.failures,[]);}finally{await s.context.close();}}
 t.after(()=>writeFile(join(out,'interaction-findings.json'),JSON.stringify(findings,null,2)));
 await t.test('PC星图从阅读返回首页，页面焦点与输入不丢失',async()=>check(1440,async p=>{
  await p.locator('.article-grid .read-button').first().click();await p.locator('.reading-page').waitFor();await p.getByRole('button',{name:'打开圆盘导航'}).click();await p.getByRole('dialog',{name:'小站星图导航'}).getByRole('link',{name:'首页',exact:true}).click();await p.locator('.wheel-dialog').waitFor({state:'detached'});
  const reading=await p.locator('.reading-page').count();findings.push({case:'star-home-from-reader',reading});assert.equal(reading,0,'选择首页应关闭当前文章，不是继续停在阅读视图');await p.locator('.hero-card').waitFor();
  await p.getByRole('button',{name:'打开圆盘导航'}).click();await p.getByRole('dialog',{name:'小站星图导航'}).getByRole('link',{name:'搜索',exact:true}).click();await p.locator('.wheel-dialog').waitFor({state:'detached'});await p.locator('.site-search input').fill('留白');await p.locator('.site-search-result').waitFor();assert.equal(await p.locator('.site-search input').inputValue(),'留白');await p.screenshot({path:join(out,'visual','1440-search-navigation.png')});
 }));
 await t.test('PC文章标签、返回/前进、目录关闭与锚点到达',async()=>check(1440,async p=>{
  await p.locator('.article-grid .tags a').first().click();await p.getByRole('heading',{name:'#生活',exact:true}).waitFor();assert.equal(await p.locator('.archive-row').count(),1);await p.goBack();await p.locator('.hero-card').waitFor();await p.goForward();await p.getByRole('heading',{name:'#生活',exact:true}).waitFor();
  await p.getByRole('navigation',{name:'主要导航'}).getByRole('link',{name:'首页',exact:true}).click();await p.locator('.hero-card').waitFor();await p.getByText('小站目录',{exact:false}).first().click();await p.locator('.journal-menu[open]').waitFor();await p.keyboard.press('Escape');assert.equal(await p.locator('.journal-menu').getAttribute('open'),null);
  await p.locator('.hero-copy .primary-button').click();await p.waitForTimeout(500);const top=await p.locator('#articles').evaluate(e=>e.getBoundingClientRect().top);findings.push({case:'read-anchor',top});assert.ok(top>=-4&&top<200,'开始阅读应滚到文章锚点，不能被路由处理滚回页顶');
 }));
 await t.test('1440/390弹窗关闭及登录焦点、快速主题切换不重置输入',async()=>{
  for(const width of [1440,390])await check(width,async p=>{
   const toggle=p.getByRole('button',{name:'打开头像菜单'});const openSettings=async()=>{await toggle.click();await p.getByRole('menuitem',{name:'外观设置',exact:true}).click();};await openSettings();const dialog=p.getByRole('dialog',{name:'我的设置',exact:true});await dialog.waitFor();for(const theme of ['dark','light','dark'])await dialog.getByLabel('显示主题').selectOption(theme);assert.equal(await p.locator('.journal.dark').count(),1);await p.keyboard.press('Escape');await dialog.waitFor({state:'detached'});assert.equal(await toggle.evaluate(e=>e===document.activeElement),true);
   await openSettings();await dialog.getByRole('button',{name:'去登录 →',exact:true}).click();await p.locator('.auth-dialog[open]').waitFor();assert.equal(await p.locator('.auth-dialog').evaluate(e=>e.contains(document.activeElement)),true,'设置关闭后不应抢走登录弹窗焦点');await p.keyboard.press('Escape');await p.locator('.auth-dialog').waitFor({state:'detached'});
   await p.getByRole('navigation',{name:'主要导航'}).getByRole('link',{name:'搜索',exact:true}).click();await p.locator('.site-search input').fill('留白');await p.locator('.site-search-result').waitFor();for(const theme of ['light','dark','auto','light'])await p.getByLabel('主题模式',{exact:true}).selectOption(theme);assert.equal(await p.locator('.site-search input').inputValue(),'留白');
   await p.getByLabel('主题模式',{exact:true}).selectOption('dark');await p.waitForTimeout(400);await p.getByLabel('主题模式',{exact:true}).selectOption('light');
   const contrast=await p.evaluate(()=>new Promise(resolve=>{const values=[],luma=rgb=>rgb.map(x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;}).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0),rgb=v=>v.match(/[\d.]+/g).slice(0,3).map(Number);let start;const tick=now=>{start??=now;const a=luma(rgb(getComputedStyle(document.querySelector('.search-masthead h1')).color)),b=luma(rgb(getComputedStyle(document.querySelector('.journal')).backgroundColor));values.push((Math.max(a,b)+.05)/(Math.min(a,b)+.05));if(now-start<380)requestAnimationFrame(tick);else resolve({min:Math.min(...values),samples:values.length});};requestAnimationFrame(tick);}));findings.push({case:'theme-transition-heading-contrast',width,...contrast});assert.ok(contrast.min>=4.5,'主题过渡中正文/标题不能先换成深色而页面还停在深色背景：'+contrast.min);await p.screenshot({path:join(out,'visual',width+'-theme-input.png')});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  });
 });
});
