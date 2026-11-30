import {test} from 'node:test';import assert from 'node:assert/strict';import {spawn,execFile} from 'node:child_process';import {promisify} from 'node:util';import {createServer} from 'node:net';import {join} from 'node:path';import {createRequire} from 'node:module';import {randomUUID} from 'node:crypto';
const require=createRequire(import.meta.url),{WebSocket}=require('../vendor/ws');
test('最终启动包：便携Node、双客户端、重复启动、只停止本包服务',async t=>{
 const root=process.env.MOWU_LAN_PACKAGE;assert.ok(root,'须指定最终包目录');const exec=promisify(execFile);
 const probe=createServer();await new Promise(r=>probe.listen(0,'127.0.0.1',r));const port=probe.address().port;await new Promise(r=>probe.close(r));
 const node=join(root,'runtime/node.exe'),child=spawn(node,[join(root,'launch.mjs'),'--no-open','--host=127.0.0.1','--port='+port],{windowsHide:true,stdio:['pipe','pipe','pipe']});let output='';child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>output+=b);
 t.after(async()=>{if(child.exitCode===null){child.stdin.write('q\n');await Promise.race([new Promise(r=>child.once('exit',r)),new Promise(r=>setTimeout(r,3000))]);if(child.exitCode===null)child.kill();}});
 for(let i=0;i<200&&!output.includes('游戏地址：');i++)await new Promise(r=>setTimeout(r,20));assert.ok(output.includes('游戏地址：'),output);
 const base='http://127.0.0.1:'+port;const html=await (await fetch(base)).text();for(const path of [...html.matchAll(/(?:src|href)="\.\/([^"]+)"/g)].map(m=>m[1]))assert.equal((await fetch(base+'/'+path)).status,200);
 const state=await(await fetch(base+'/api/lan-status')).json();assert.deepEqual(state.games,[],'不再启动或展示第三方Go游戏');
 const clients=[];t.after(()=>clients.forEach(c=>c.ws.terminate()));for(let i=0;i<2;i++){const ws=new WebSocket(base.replace('http','ws')+'/api/snake/rooms/PACK0001?'+new URLSearchParams({player:randomUUID(),name:'包内玩家'+i,...(i===0?{create:'1',limit:'2'}:{})}),{origin:base}),c={ws,state:null};clients.push(c);ws.on('message',b=>{const d=JSON.parse(b);if(d.room)c.state=d.room;});await new Promise((r,j)=>{ws.once('open',r);ws.once('error',j);});}
 for(let i=0;i<100&&!clients.every(c=>c.state?.players.length===2);i++)await new Promise(r=>setTimeout(r,10));assert.ok(clients.every(c=>c.state.players.length===2));
 await assert.rejects(()=>exec(node,[join(root,'launch.mjs'),'--host=127.0.0.1','--port='+port],{windowsHide:true}),e=>e.stderr.includes('已有服务运行'));
 assert.equal((await fetch(base)).status,200,'重复启动失败不关闭原服务');const exited=new Promise(r=>child.once('exit',r));await exec(node,[join(root,'stop.mjs')],{windowsHide:true});await exited;assert.equal(child.exitCode,0);await assert.rejects(()=>fetch(base));
});
