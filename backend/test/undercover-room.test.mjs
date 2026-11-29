import {test} from 'node:test';import assert from 'node:assert/strict';import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
test('真实Durable Object WebSocket四客户端：准备、秘密隔离、投票结算、重连和移交',async t=>{
 const mf=new Miniflare(convertV4MiniflareOptions({modules:true,scriptPath:new URL('../undercover-room.mjs',import.meta.url).pathname.replace(/^\/([A-Z]:)/,'$1'),compatibilityDate:'2026-11-01',durableObjects:{GAME_ROOMS:{className:'UndercoverRoom',useSQLite:true}}}));t.after(()=>mf.dispose());
 const clients=[];
 async function join(token,name,create=false){const r=await mf.dispatchFetch('http://local/api/rooms/ABCD1234?'+new URLSearchParams({player:token,name,...(create?{create:'1'}:{})}),{headers:{Upgrade:'websocket'}});assert.equal(r.status,101);const ws=r.webSocket;ws.accept();const client={ws,state:null,errors:[]};ws.addEventListener('message',event=>{const data=JSON.parse(event.data);if(data.room)client.state=data.room;else client.errors.push(data.error);});clients.push(client);return client;}
 async function wait(check){for(let i=0;i<100;i++){if(check())return;await new Promise(r=>setTimeout(r,20));}assert.fail('房间状态未达到预期');}
 async function send(c,action){c.ws.send(JSON.stringify(action));await new Promise(r=>setTimeout(r,130));}
 const ids=Array.from({length:4},()=>crypto.randomUUID());for(let i=0;i<4;i++)await join(ids[i],'玩家'+i,i===0);
 await wait(()=>clients.every(c=>c.state?.players.length===4));
 for(const c of clients)await send(c,{type:'ready'});
 await send(clients[0],{type:'start'});await wait(()=>clients.every(c=>c.state?.phase==='describe'));
 for(const c of clients){assert.ok(c.state.self.word);assert.equal(c.state.result,null);for(const p of c.state.players){assert.equal(p.word,undefined);assert.equal(p.undercover,undefined);}assert.equal(c.state.self.id===ids[clients.indexOf(c)],false,'公开玩家ID不泄漏重连凭据');}
 const wordCounts={};for(const c of clients)wordCounts[c.state.self.word]=(wordCounts[c.state.self.word]||0)+1;assert.deepEqual(Object.values(wordCounts).sort(),[1,3]);
 const undercover=clients.find(c=>wordCounts[c.state.self.word]===1),others=clients.filter(c=>c!==undercover);
 await send(clients[1],{type:'next'});assert.ok(clients[1].errors.length,'服务端拒绝非当前轮次');
 while(clients[0].state.phase==='describe'){const current=clients.find(c=>c.state.self.id===clients[0].state.turn);await send(current,{type:'next'});}
 for(const c of clients)await send(c,{type:'vote',target:c===undercover?others[0].state.self.id:undercover.state.self.id});
 await wait(()=>clients.every(c=>c.state.phase==='ended'));assert.equal(clients[0].state.result.winner,'平民');
 await send(clients[0],{type:'restart'});await wait(()=>clients.every(c=>c.state.phase==='lobby'));
 const replaced=await join(ids[2],'玩家2');await wait(()=>replaced.state?.self.id===clients[2].state.self.id);assert.equal(replaced.state.players.length,4);
 const oldHost=clients[0].state.host;clients[0].ws.close();await wait(()=>replaced.state.host!==oldHost);assert.ok(replaced.state.players.some(p=>p.id===replaced.state.host));
 for(const c of clients)if(c.ws.readyState===1)c.ws.close();
});

test('主动退出：立即准备/投票后退出持久化、确认、房主移交和断线恢复',async t=>{
 const {readFile}=await import('node:fs/promises');
 const source=await readFile(new URL('../undercover-room.mjs',import.meta.url),'utf8');
 // Local inspection adapter only: read real DO storage without a product debug API.
 const mf=new Miniflare(convertV4MiniflareOptions({modules:true,script:source+`\nexport class InspectableRoom extends UndercoverRoom { async fetch(request) { if(new URL(request.url).searchParams.has('testSnapshot')) return Response.json(await this.ctx.storage.get('room')); return super.fetch(request); } }`,compatibilityDate:'2026-11-01',durableObjects:{GAME_ROOMS:{className:'InspectableRoom',useSQLite:true}}}));t.after(()=>mf.dispose());
 async function scenario(code){
  const clients=[];t.after(()=>{for(const c of clients)if(c.ws.readyState===1)c.ws.close();});
  async function wait(check){for(let i=0;i<150;i++){if(check())return;await new Promise(r=>setTimeout(r,10));}assert.fail('退出/存储未达到预期');}
  async function join(token,name,create=false){const res=await mf.dispatchFetch('http://local/api/rooms/'+code+'?'+new URLSearchParams({player:token,name,...(create?{create:'1'}:{})}),{headers:{Upgrade:'websocket'}});assert.equal(res.status,101);const ws=res.webSocket;ws.accept();const c={ws,state:null,left:false,errors:[]};ws.addEventListener('message',event=>{const data=JSON.parse(event.data);if(data.room)c.state=data.room;if(data.left)c.left=true;if(data.error)c.errors.push(data.error);});clients.push(c);return c;}
  const tokens=Array.from({length:4},()=>crypto.randomUUID());for(let i=0;i<4;i++)await join(tokens[i],'玩家'+i,i===0);
  await wait(()=>clients.every(c=>c.state?.players.length===4));
  const snapshot=async()=>{const res=await mf.dispatchFetch('http://local/api/rooms/'+code+'?testSnapshot=1');return res.json();};
  return {clients,tokens,join,wait,snapshot};
 }
 await t.test('准备后同一轮事件立即退出，普通玩家与房主都从存储和广播移除',async()=>{
  for(const index of [1,0]){
   const {clients,wait,snapshot}=await scenario('LEAVE00'+index),c=clients[index],id=c.state.self.id;
   c.ws.send(JSON.stringify({type:'ready'}));c.ws.send(JSON.stringify({type:'leave'}));
   await wait(()=>c.left);await wait(()=>clients.filter(x=>x!==c).every(x=>!x.state.players.some(p=>p.id===id)));
   const stored=await snapshot();assert.equal(stored.players.some(p=>p.id===id),false);assert.equal(stored.players.length,3);assert.ok(stored.players.some(p=>p.id===stored.host));assert.deepEqual(c.errors,[]);
  }
 });
 await t.test('退出豁免不放宽普通行动限流',async()=>{
  const {clients,wait,snapshot}=await scenario('RATE0001'),c=clients[0];c.ws.send(JSON.stringify({type:'ready'}));c.ws.send(JSON.stringify({type:'ready'}));await wait(()=>c.errors.length===1);assert.match(c.errors[0],/操作过快/);assert.equal((await snapshot()).players.find(p=>p.id===c.state.self.id).ready,true);c.ws.send(JSON.stringify({type:'leave'}));await wait(()=>c.left);assert.equal((await snapshot()).players.length,3);
 });
 await t.test('投票后立即退出不被限流；短暂断线仍保留玩家并可恢复',async()=>{
  const {clients,tokens,join,wait,snapshot}=await scenario('VOTE0001');
  for(const c of clients)c.ws.send(JSON.stringify({type:'ready'}));await wait(()=>clients[0].state.players.every(p=>p.ready));await new Promise(r=>setTimeout(r,120));clients[0].ws.send(JSON.stringify({type:'start'}));await wait(()=>clients.every(c=>c.state.phase==='describe'));
  for(const c of clients){await new Promise(r=>setTimeout(r,120));c.ws.send(JSON.stringify({type:'next'}));}
  await wait(()=>clients.every(c=>c.state.phase==='vote'));const c=clients[1],id=c.state.self.id;c.ws.send(JSON.stringify({type:'vote',target:clients[0].state.self.id}));c.ws.send(JSON.stringify({type:'leave'}));await wait(()=>c.left);assert.equal((await snapshot()).players.some(p=>p.id===id),false);
  const disconnected=clients[2],savedId=disconnected.state.self.id;disconnected.ws.close();await wait(()=>disconnected.ws.readyState===3);assert.equal((await snapshot()).players.some(p=>p.id===savedId),true);const replacement=await join(tokens[2],'玩家2');await wait(()=>replacement.state?.self.id===savedId);assert.equal(replacement.state.players.length,3);
 });
});
