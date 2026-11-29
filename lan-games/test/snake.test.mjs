import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {createSnakeRoom,joinSnake,snakeAction,tickSnake,disconnectSnake} from '../snake-engine.mjs';
import {startLanServer} from '../server.mjs';
const require=createRequire(import.meta.url),{WebSocket}=require('../vendor/ws');
function game(count=2){const r=createSnakeRoom('TEST0001','p0',count,0);for(let i=0;i<count;i++){joinSnake(r,'p'+i,'玩家'+i,0);snakeAction(r,'p'+i,{type:'ready'},0);}snakeAction(r,'p0',{type:'start'},0);return r;}
function place(p,x,y,dir='right'){Object.assign(p,{body:[{x,y},{x:x-(dir==='right'?1:dir==='left'?-1:0),y:y-(dir==='down'?1:dir==='up'?-1:0)}],dir,queued:null});}
test('人数2—8、准备和房主权限、禁止伪造得分与反向',()=>{
 assert.throws(()=>createSnakeRoom('TEST0001','p',1));assert.throws(()=>createSnakeRoom('TEST0001','p',9));
 const r=createSnakeRoom('TEST0001','p0',2,0);joinSnake(r,'p0','甲');assert.throws(()=>snakeAction(r,'p0',{type:'start'}));joinSnake(r,'p1','乙');assert.throws(()=>joinSnake(r,'p2','丙'));
 snakeAction(r,'p0',{type:'ready'});assert.throws(()=>snakeAction(r,'p0',{type:'start'}));snakeAction(r,'p1',{type:'ready'});assert.throws(()=>snakeAction(r,'p1',{type:'start'}));snakeAction(r,'p0',{type:'start'},0);
 assert.throws(()=>snakeAction(r,'p0',{type:'score',score:100}));assert.throws(()=>snakeAction(r,'p0',{type:'turn',direction:'left'}));snakeAction(r,'p0',{type:'turn',direction:'down'});assert.throws(()=>snakeAction(r,'p0',{type:'turn',direction:'left'}));assert.equal(r.players[0].score,0);
 const eight=game(8);assert.equal(eight.players.length,8);assert.equal(new Set(eight.players.flatMap(p=>p.body.map(b=>`${b.x},${b.y}`))).size,24);
});
test('真实计分、增长、撞墙淘汰、胜者优先、重开归零',()=>{
 const r=game();place(r.players[0],5,5);place(r.players[1],31,18);r.food=[{x:6,y:5}];tickSnake(r,180,()=>0);
 assert.equal(r.players[0].score,10);assert.equal(r.players[0].body.length,3);assert.equal(r.players[1].alive,false);assert.equal(r.result.winner,'p0');assert.equal(r.result.ranking[0].rank,1);
 snakeAction(r,'p0',{type:'restart'});assert.equal(r.phase,'lobby');assert.ok(r.players.every(p=>!p.ready&&p.score===0&&p.body.length===0));
});
test('相同目标格共同淘汰，全灭平局，同分并列',()=>{
 const r=game();place(r.players[0],10,10,'right');place(r.players[1],12,10,'left');r.food=[];tickSnake(r,180,()=>0);
 assert.equal(r.result.draw,true);assert.equal(r.result.winner,null);assert.deepEqual(r.result.ranking.map(p=>p.rank),[1,1]);
});
test('交换头部、自己蛇身与其他蛇身均碰撞；腾空蛇尾允许进入',()=>{
 const swap=game();place(swap.players[0],10,10);place(swap.players[1],11,10,'left');swap.food=[];tickSnake(swap,180);assert.equal(swap.result.draw,true);
 const body=game(3);place(body.players[0],5,5);place(body.players[1],6,6,'up');place(body.players[2],20,20);body.players[1].body=[{x:6,y:6},{x:6,y:5},{x:7,y:5}];body.food=[];tickSnake(body,180);assert.equal(body.players[0].alive,false);
 const self=game();self.players[0].body=[{x:5,y:5},{x:5,y:6},{x:6,y:6},{x:6,y:5},{x:7,y:5}];self.food=[];tickSnake(self,180);assert.equal(self.players[0].alive,false);
 const tail=game();tail.players[0].body=[{x:5,y:5},{x:5,y:6},{x:6,y:6},{x:6,y:5}];tail.food=[];tickSnake(tail,180);assert.equal(tail.players[0].alive,true);
});
test('排名胜者优先、其余按分数、同分并列；离开即时淘汰及房主移交',()=>{
 const r=game(4);r.players[0].score=0;r.players[1].score=30;r.players[2].score=30;r.players[3].score=10;
 snakeAction(r,'p1',{type:'leave'});snakeAction(r,'p2',{type:'leave'});snakeAction(r,'p3',{type:'leave'});
 assert.deepEqual(r.result.ranking.map(p=>[p.id,p.rank]),[['p0',1],['p1',2],['p2',2],['p3',4]]);
 const other=game();snakeAction(other,'p0',{type:'leave'});assert.equal(other.host,'p1');assert.equal(other.result.winner,'p1');assert.throws(()=>joinSnake(other,'p0','甲'));
});
test('断线不抢回房主、15秒重连宽限、超时淘汰及等待席位释放',()=>{
 const r=game();disconnectSnake(r,'p0',0);assert.equal(r.host,'p1');joinSnake(r,'p0','玩家0',100);assert.equal(r.host,'p1');assert.equal(r.players[0].online,true);
 disconnectSnake(r,'p0',200);tickSnake(r,15201);assert.equal(r.players[0].alive,false);assert.equal(r.result.winner,'p1');
 const lobby=createSnakeRoom('LOBBY001','p0',2,0);joinSnake(lobby,'p0','甲',0);joinSnake(lobby,'p1','乙',0);disconnectSnake(lobby,'p0',0);tickSnake(lobby,15001);assert.equal(lobby.players.length,1);assert.equal(lobby.host,'p1');
});
const wait=async fn=>{for(let i=0;i<300;i++){if(fn())return;await new Promise(r=>setTimeout(r,10));}assert.fail('等待服务端状态超时');};
test('真实HTTP/WebSocket多客户端：容量、准备、计分、碰撞、结算、重连、退出',async t=>{
 const s=await startLanServer({port:0});t.after(()=>s.stop());const base='http://127.0.0.1:'+s.port,clients=[];t.after(()=>clients.forEach(c=>c.ws.terminate()));
 async function join(token,create=false){const ws=new WebSocket(base.replace('http','ws')+'/api/snake/rooms/SNAKE001?'+new URLSearchParams({player:token,name:'玩家'+clients.length,...(create?{create:'1',limit:'2'}:{})}),{origin:base}),c={ws,state:null,left:false,errors:[]};clients.push(c);ws.on('message',b=>{const d=JSON.parse(b);if(d.room)c.state=d.room;if(d.left)c.left=true;if(d.error)c.errors.push(d.error);});await new Promise((r,j)=>{ws.once('open',r);ws.once('error',j);});await wait(()=>c.state);return c;}
 const token=randomUUID(),a=await join(token,true),b=await join(randomUUID());await wait(()=>a.state.players.length===2);
 async function denied(origin=base,path='/api/snake/rooms/SNAKE001'){return new Promise(resolve=>{const ws=new WebSocket(base.replace('http','ws')+path+'?'+new URLSearchParams({player:randomUUID(),name:'额外玩家'}),{origin});ws.on('unexpected-response',(_q,r)=>{r.resume();ws.terminate();resolve(r.statusCode);});ws.on('error',()=>{});});}
 assert.equal(await denied(),409);assert.equal(await denied('https://evil.example'),403);
 a.ws.send(JSON.stringify({type:'ready'}));b.ws.send(JSON.stringify({type:'ready'}));await wait(()=>a.state.players.every(p=>p.ready));await new Promise(r=>setTimeout(r,40));a.ws.send(JSON.stringify({type:'start'}));await wait(()=>b.state.phase==='playing');
 // Test controls only the isolated server's board fixture, never a production API.
 const r=s.snakeRooms.get('SNAKE001');r.nextStep=Date.now()+500;place(r.players[0],5,5);place(r.players[1],31,18);r.food=[{x:6,y:5}];
 await wait(()=>a.state.phase==='ended'&&b.state.phase==='ended');assert.equal(a.state.result.winner,a.state.self);assert.equal(a.state.players[0].score,10);assert.deepEqual(a.state.players,b.state.players);
 a.ws.send(JSON.stringify({type:'restart'}));await wait(()=>b.state.phase==='lobby');a.ws.close();await wait(()=>!b.state.players[0].online);assert.equal(b.state.host,b.state.self);
 const restored=await join(token);assert.equal(restored.state.self,a.state.self);assert.equal(restored.state.host,b.state.self);
 restored.ws.send(JSON.stringify({type:'ready'}));restored.ws.send(JSON.stringify({type:'leave'}));await wait(()=>restored.left&&b.state.players.length===1);
 assert.equal((await fetch(base+'/api/auth/me')).status,404);
});
test('无棋盘夹具的自然完整对局，以及真实8人加入与第9人拒绝',async t=>{
 const service=await startLanServer({port:0});t.after(()=>service.stop());const origin='http://127.0.0.1:'+service.port,clients=[];t.after(()=>clients.forEach(c=>c.ws.terminate()));
 async function join(code,i,create=false,limit=8){const ws=new WebSocket(origin.replace('http','ws')+'/api/snake/rooms/'+code+'?'+new URLSearchParams({player:randomUUID(),name:'实测'+i,...(create?{create:'1',limit:String(limit)}:{})}),{origin}),c={ws,state:null};clients.push(c);ws.on('message',b=>{const d=JSON.parse(b);if(d.room)c.state=d.room;});await new Promise((r,j)=>{ws.once('open',r);ws.once('error',j);});await wait(()=>c.state);return c;}
 const a=await join('NATURAL1',0,true,2),b=await join('NATURAL1',1);a.ws.send(JSON.stringify({type:'ready'}));b.ws.send(JSON.stringify({type:'ready'}));await wait(()=>a.state.players.every(p=>p.ready));await new Promise(r=>setTimeout(r,40));a.ws.send(JSON.stringify({type:'start'}));await wait(()=>a.state.phase==='playing');
 for(let i=0;i<800&&a.state.phase!=='ended';i++)await new Promise(r=>setTimeout(r,10));await wait(()=>b.state.phase==='ended');assert.equal(a.state.result.draw,true);assert.deepEqual(a.state.result,b.state.result);
 const full=[];for(let i=0;i<8;i++)full.push(await join('EIGHT001',i,i===0));await wait(()=>full.every(c=>c.state.players.length===8));
 const status=await new Promise(resolve=>{const ws=new WebSocket(origin.replace('http','ws')+'/api/snake/rooms/EIGHT001?'+new URLSearchParams({player:randomUUID(),name:'第9人'}),{origin});ws.on('unexpected-response',(_q,r)=>{r.resume();ws.terminate();resolve(r.statusCode);});ws.on('error',()=>{});});assert.equal(status,409);
 for(const c of full)c.ws.send(JSON.stringify({type:'ready'}));await wait(()=>full[0].state.players.every(p=>p.ready));await new Promise(r=>setTimeout(r,40));full[0].ws.send(JSON.stringify({type:'start'}));await wait(()=>full.every(c=>c.state.phase==='playing'));
});
