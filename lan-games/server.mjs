import {createServer as httpServer} from 'node:http';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {dirname,join,resolve,extname,sep} from 'node:path';
import {networkInterfaces} from 'node:os';
import {createRequire} from 'node:module';
import {playerView,roomAction} from '../backend/undercover-room.mjs';
import {qrSvg} from './qr.mjs';
import {snakeSockets} from './snake-sockets.mjs';
const require=createRequire(import.meta.url),{WebSocketServer,WebSocket}=require('./vendor/ws');
export const privateIPv4=ip=>ip.startsWith('10.')||ip.startsWith('192.168.')||/^172\.(1[6-9]|2\d|3[01])\./.test(ip);
export function addresses(){return Object.entries(networkInterfaces()).flatMap(([name,items])=>items.filter(x=>x.family==='IPv4'&&!x.internal&&privateIPv4(x.address)).map(x=>({name,address:x.address})));}
export async function startLanServer({host='127.0.0.1',port=8790,staticRoot=join(dirname(fileURLToPath(import.meta.url)),'dist'),maxRooms=30,ttl=7200000,games=[]}={}){
 if(host!=='127.0.0.1'&&!addresses().some(x=>x.address===host))throw Error('只能选择本机私有IPv4地址，禁止公网、VPN中继地址或0.0.0.0。');
 if(!Number.isInteger(port)||port<0||port>65535)throw Error('端口必须为1—65535。');
 const rooms=new Map(),connections=new Map(),wss=new WebSocketServer({noServer:true,maxPayload:512,perMessageDeflate:false}),snake=snakeSockets({maxRooms});let boundPort,stopping=false;
 const allowedHost=req=>req.headers.host===host+':'+boundPort||(host==='127.0.0.1'&&req.headers.host==='localhost:'+boundPort);
 function removeExpired(){const now=Date.now();for(const [code,room]of rooms)if(now>=room.expires){for(const ws of connections.get(code)||[])ws.close(1000,'房间已过期');connections.delete(code);rooms.delete(code);}}
 function broadcast(code){const room=rooms.get(code);if(!room)return;for(const ws of connections.get(code)||[])if(ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify({room:{...playerView(room,ws.player),limit:room.limit||10,private:!!room.private}}));}
 function disconnect(ws){const peers=connections.get(ws.code);peers?.delete(ws);const room=rooms.get(ws.code);if(!room||room.host!==ws.player)return;const online=new Set([...(peers||[])].filter(s=>s.readyState===WebSocket.OPEN).map(s=>s.player));if(online.has(ws.player))return;const next=room.players.find(p=>online.has(p.id));if(next){room.host=next.id;broadcast(ws.code);}}
 const server=httpServer(async(req,res)=>{
  if(!allowedHost(req)){res.writeHead(403);res.end('主机地址不匹配');return;}
  if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405);res.end();return;}
  let path;try{path=decodeURIComponent(new URL(req.url,'http://local').pathname);}catch{res.writeHead(400);res.end();return;}
  if(path==='/api/qr'){try{const target=new URL(req.url,'http://local').searchParams.get('url'),u=new URL(target);if(u.origin!=='http://'+host+':'+boundPort)throw Error('仅支持当前服务地址');res.writeHead(200,{'Content-Type':'image/svg+xml','Cache-Control':'private,max-age=3600'});res.end(qrSvg(target));}catch{res.writeHead(400);res.end('地址不支持二维码，请复制链接');}return;}
  if(path==='/api/lan-rooms'){const summaries=[];for(const [game,map]of [['undercover',rooms],['snake',snake.rooms]])for(const r of map.values())if(!r.private&&r.expires>Date.now()&&r.phase==='lobby'&&r.players.length<(r.limit||10))summaries.push({code:r.code,game,count:r.players.filter(p=>!p.departed).length,limit:r.limit||10,phase:r.phase});res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(summaries));return;}
  if(path==='/api/lan-status'){res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify({mode:'lan',port:boundPort,roomHours:ttl/3600000,storage:'memory',offline:true,games}));return;}
  if(path.startsWith('/api/')){res.writeHead(404);res.end('此独立服务不提供博客账号或数据库接口');return;}
  const file=resolve(staticRoot,'.'+(path==='/'?'/index.html':path));if(!file.startsWith(resolve(staticRoot)+sep)){res.writeHead(403);res.end();return;}
  try{const body=await readFile(file);const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon'}[extname(file)]||'application/octet-stream';res.writeHead(200,{'Content-Type':mime,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' ws:; img-src 'self' data:; font-src 'self'; frame-ancestors 'none'"});res.end(req.method==='HEAD'?undefined:body);}catch{res.writeHead(404);res.end('局域网页面尚未生成或地址不存在，请重新构建启动包。');}
 });
 server.on('upgrade',(req,socket,head)=>{
  const deny=status=>{socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);};
  if(stopping||!allowedHost(req)){deny('403 Forbidden');return;}
  const origin=req.headers.origin;if(origin&&!['http://'+host+':'+boundPort,...(host==='127.0.0.1'?['http://localhost:'+boundPort]:[])].includes(origin)){deny('403 Forbidden');return;}
  let url;try{url=new URL(req.url,'http://local');}catch{deny('400 Bad Request');return;}
  if(url.pathname.startsWith('/api/snake/rooms/')){snake.upgrade(req,socket,head,url);return;}
  if(!/^\/api\/rooms\/[A-Z0-9]{8}$/.test(url.pathname)){deny('404 Not Found');return;}
  removeExpired();const token=url.searchParams.get('player'),name=url.searchParams.get('name')?.trim(),code=url.pathname.split('/').at(-1);
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(token||'')||!name||name.length>24){deny('400 Bad Request');return;}
  const id=createHash('sha256').update(token).digest('hex');let room=rooms.get(code);
  if(!room){if(url.searchParams.get('create')!=='1'){deny('404 Not Found');return;}if(rooms.size>=maxRooms){deny('503 Service Unavailable');return;}room={code,private:url.searchParams.get('private')==='1',limit:Number(url.searchParams.get('limit')||10),phase:'lobby',players:[],host:id,votes:{},round:0,expires:Date.now()+ttl};if(!Number.isInteger(room.limit)||room.limit<4||room.limit>10){deny('400 Bad Request');return;}rooms.set(code,room);}
  if(!room.players.some(p=>p.id===id)){if(room.phase!=='lobby'||room.players.length>=(room.limit||10)){deny('409 Conflict');return;}room.players.push({id,name,ready:false,alive:true});}
  wss.handleUpgrade(req,socket,head,ws=>{
   ws.player=id;ws.code=code;ws.last=0;ws.alive=true;const peers=connections.get(code)||new Set();connections.set(code,peers);peers.add(ws);for(const old of peers)if(old!==ws&&old.player===id)old.close(1000,'已在新连接恢复');
   ws.on('error',()=>{});ws.on('pong',()=>ws.alive=true);ws.on('close',()=>disconnect(ws));
   ws.on('message',(bytes,binary)=>{try{if(binary)throw Error('只接受文本操作');const current=rooms.get(code);if(!current||Date.now()>=current.expires)throw Error('房间已过期');const action=JSON.parse(bytes.toString()),now=Date.now();if(action?.type!=='leave'&&now-ws.last<100)throw Error('操作过快，请稍候。');ws.last=now;if(action.type==='configure'){if(current.host!==id||current.phase!=='lobby'||!Number.isInteger(action.limit)||action.limit<Math.max(4,current.players.length)||action.limit>10||typeof action.private!=='boolean')throw Error('房主只能在等待时设置有效人数和公开状态');current.limit=action.limit;current.private=action.private;current.players.forEach(p=>p.ready=false);}else roomAction(current,id,action);if(action.type==='leave'){ws.send(JSON.stringify({left:true}));ws.close(1000,'已离开');}broadcast(code);}catch(e){if(ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify({error:e.message}));}});
   broadcast(code);
  });
 });
 const tick=setInterval(()=>{removeExpired();for(const peers of connections.values())for(const ws of peers){if(!ws.alive){ws.terminate();continue;}ws.alive=false;ws.ping();}},15000);tick.unref();
 try{await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,host,()=>{server.removeListener('error',reject);boundPort=server.address().port;resolve();});});}catch(e){clearInterval(tick);await snake.stop();await new Promise(r=>wss.close(r));throw e;}
 return {host,port:boundPort,server,rooms,snakeRooms:snake.rooms,async stop(){if(stopping)return;stopping=true;clearInterval(tick);await snake.stop();for(const peers of connections.values())for(const ws of peers)ws.terminate();await new Promise(r=>wss.close(r));server.closeAllConnections();await new Promise(r=>server.close(r));rooms.clear();connections.clear();}};
}
