import {test} from 'node:test';import assert from 'node:assert/strict';import {mkdir,writeFile} from 'node:fs/promises';import {join} from 'node:path';import {startLanServer} from '../server.mjs';
const {chromium}=await import(process.env.BLOG_TEST_PLAYWRIGHT_MODULE||'playwright');
test('自研贪吃蛇：真实Edge双客户端联机、计分、结算、重连、窄屏与离线资源',async t=>{
 const out=process.env.MOWU_LAN_OUT;await mkdir(join(out,'visual'),{recursive:true});const s=await startLanServer({port:0});const origin='http://127.0.0.1:'+s.port;
 const browser=await chromium.launch({headless:true,channel:'msedge'});t.after(async()=>{await browser.close();await s.stop();});const pages=[],errors=[],external=[];
 for(const width of [1440,390]){const c=await browser.newContext({viewport:{width,height:1000},isMobile:width===390,hasTouch:width===390});await c.route('**/*',r=>{const url=r.request().url();if(url.startsWith(origin+'/'))return r.continue();external.push(url);return r.abort();});const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));await p.goto(origin+'/#snake');await p.getByLabel('本局昵称').fill(width===1440?'纸上青蛇':'朱砂小蛇');pages.push(p);}
 const [a,b]=pages;await a.getByLabel('人数上限').selectOption('2');await a.getByRole('button',{name:'创建贪吃蛇房间',exact:true}).click();await a.getByRole('heading',{name:/房间 [A-Z0-9]{8}/}).waitFor();const code=(await a.getByRole('heading',{name:/房间 [A-Z0-9]{8}/}).innerText()).split(' ')[1];
 await b.getByLabel('房间码').fill(code);await b.getByRole('button',{name:'加入贪吃蛇房间',exact:true}).click();await b.locator('.snake-scores li').nth(1).waitFor();
 await a.getByRole('button',{name:'准备',exact:true}).click();await b.getByRole('button',{name:'准备',exact:true}).click();await a.getByRole('button',{name:'开始对局',exact:true}).click();await b.getByText('你的蛇以墨色轮廓标记头部，请控制方向。').waitFor();
 const room=s.snakeRooms.get(code);room.nextStep=Date.now()+1800;room.food=[{x:6,y:5},{x:25,y:18}];
 await a.screenshot({path:join(out,'visual','snake-desktop-playing.png'),fullPage:true});await b.screenshot({path:join(out,'visual','snake-mobile-playing.png'),fullPage:true});
 // Both clients eat from a server-side deterministic board fixture; no browser score/result API exists.
 await a.waitForFunction(()=>document.querySelector('.snake-scores')?.textContent.includes('10分'));
 await b.waitForFunction(()=>[...document.querySelectorAll('.snake-scores li')].every(el=>el.textContent.includes('10分')));
 // Keyboard works even while the start button still has focus; mobile controls send the same input.
 room.nextStep=Date.now()+500;await a.keyboard.press('ArrowDown');await b.getByRole('button',{name:'向上',exact:true}).tap();
 for(let i=0;i<20&&room.players[1].queued!=='up';i++)await new Promise(r=>setTimeout(r,10));assert.equal(room.players[0].queued,'down');assert.equal(room.players[1].queued,'up');
 await b.reload();await b.locator('.snake-scores li').nth(1).waitFor();assert.equal(room.players.length,2);assert.equal(room.players[1].online,true);
 // Direct isolated fixture for simultaneous collision, followed by the real scheduled server tick.
 room.nextStep=Date.now()+300;Object.assign(room.players[0],{body:[{x:10,y:10},{x:9,y:10}],dir:'right',queued:null});Object.assign(room.players[1],{body:[{x:12,y:10},{x:13,y:10}],dir:'left',queued:null});room.food=[];
 await a.getByRole('heading',{name:'本局平局',exact:true}).waitFor();await b.getByRole('heading',{name:'本局平局',exact:true}).waitFor();assert.equal(await a.locator('.snake-result li').count(),2);assert.ok((await a.locator('.snake-result li').allTextContents()).every(s=>s.includes('第1名')&&s.includes('10分')));
 await a.screenshot({path:join(out,'visual','snake-desktop-result.png'),fullPage:true});await b.screenshot({path:join(out,'visual','snake-mobile-result.png'),fullPage:true});
 await a.getByRole('button',{name:'再来一局',exact:true}).click();await b.getByRole('button',{name:'准备',exact:true}).waitFor();assert.ok(room.players.every(p=>p.score===0&&!p.ready));
 for(const width of [320,390,820,1440]){await a.setViewportSize({width,height:1000});assert.equal(await a.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await a.screenshot({path:join(out,'visual',`snake-lobby-${width}.png`),fullPage:true});}
 a.on('dialog',d=>d.accept());await a.getByRole('button',{name:'离开房间',exact:true}).click();await a.getByRole('button',{name:'创建贪吃蛇房间',exact:true}).waitFor();await b.getByRole('button',{name:'开始对局',exact:true}).waitFor();assert.equal(room.players.length,1);assert.equal(room.host,room.players[0].id);
 await a.evaluate(()=>localStorage.setItem('mowu-room-name',JSON.stringify({name:'过期',expires:Date.now()-1})));await a.reload();await a.getByLabel('本局昵称').waitFor();assert.equal(await a.getByLabel('本局昵称').inputValue(),'');
 assert.deepEqual(errors,[]);const unexpected=external.filter(u=>!u.startsWith('http://me.kis.v2.scr.kaspersky-labs.com/'));assert.deepEqual(unexpected,[]);
 await writeFile(join(out,'snake-browser-record.json'),JSON.stringify({origin,clients:2,widths:[320,390,820,1440],errors,externalBlocked:external,fixtures:'isolated server board only; actual sockets, UI and scheduled rules used',realSecondDevice:false},null,2));
});
