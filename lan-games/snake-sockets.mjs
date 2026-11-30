import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {createSnakeRoom,joinSnake,snakeAction,snakeView,tickSnake,disconnectSnake} from './snake-engine.mjs';
const require=createRequire(import.meta.url),{WebSocketServer,WebSocket}=require('./vendor/ws');
export function snakeSockets({maxRooms=30}={}){
 const rooms=new Map(),peers=new Map(),wss=new WebSocketServer({noServer:true,maxPayload:512,perMessageDeflate:false});
 function broadcast(code){const room=rooms.get(code);if(room)for(const ws of peers.get(code)||[])if(ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify({room:snakeView(room,ws.player)}));}
 function upgrade(req,socket,head,url){
  const deny=(status)=>socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  const code=url.pathname.split('/').at(-1),token=url.searchParams.get('player'),name=url.searchParams.get('name')?.trim();
  if(!/^\/api\/snake\/rooms\/[A-Z0-9]{8}$/.test(url.pathname)||!(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/).test(token||'')||!name||name.length>24||[...name].some(c=>c.charCodeAt(0)<32)){deny('400 Bad Request');return;}
  const id=createHash('sha256').update(token).digest('hex');let room=rooms.get(code);
  try{
   if(room&&Date.now()>=room.expires)throw Error('房间过期');
   if(!room){if(url.searchParams.get('create')!=='1'){deny('404 Not Found');return;}if(rooms.size>=maxRooms){deny('503 Service Unavailable');return;}
    room=createSnakeRoom(code,id,Number(url.searchParams.get('limit')||8));room.private=url.searchParams.get('private')==='1';rooms.set(code,room);
   }else if(url.searchParams.get('create')==='1'){deny('409 Conflict');return;}
   joinSnake(room,id,name);
  }catch{deny('409 Conflict');return;}
  wss.handleUpgrade(req,socket,head,ws=>{
   ws.player=id;ws.alive=true;ws.lastAction=0;const set=peers.get(code)||new Set();peers.set(code,set);set.add(ws);
   for(const old of set)if(old!==ws&&old.player===id)old.close(1000,'新连接已恢复');
   ws.on('error',()=>{});ws.on('pong',()=>ws.alive=true);
   ws.on('close',()=>{set.delete(ws);if(![...set].some(p=>p.player===id&&p.readyState===WebSocket.OPEN)&&rooms.has(code)){disconnectSnake(room,id);broadcast(code);}});
   ws.on('message',(raw,binary)=>{try{
    if(!rooms.has(code)||Date.now()>=room.expires)throw Error('房间已过期');if(binary)throw Error('只接受文本操作');
    const action=JSON.parse(raw.toString()),now=Date.now();
    // Leave always bypasses throttling. Direction input is separately limited by one turn/tick.
    if(action.type!=='leave'&&now-ws.lastAction<35)throw Error('操作过快');ws.lastAction=now;
    if(action.type==='configure'){if(room.host!==id||room.phase!=='lobby'||!Number.isInteger(action.limit)||action.limit<Math.max(2,room.players.length)||action.limit>8||typeof action.private!=='boolean')throw Error('房主只能在等待时配置');room.limit=action.limit;room.private=action.private;room.players.forEach(p=>p.ready=false);}else snakeAction(room,id,action,now);if(action.type==='leave'){ws.send(JSON.stringify({left:true}));ws.close(1000,'已退出');}broadcast(code);
   }catch(e){if(ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify({error:e.message}));}});broadcast(code);
  });
 }
 const timer=setInterval(()=>{const now=Date.now();for(const [code,room]of rooms){
  if(now>=room.expires){for(const ws of peers.get(code)||[])ws.close(1000,'房间已过期');rooms.delete(code);peers.delete(code);continue;}
  const before=room.players.length;if(tickSnake(room,now)||room.players.length!==before)broadcast(code);
  if(!room.players.length){rooms.delete(code);peers.delete(code);}
 }},30);timer.unref();
 const heartbeat=setInterval(()=>{for(const set of peers.values())for(const ws of set){if(!ws.alive)ws.terminate();else{ws.alive=false;ws.ping();}}},5000);heartbeat.unref();
 return {upgrade,rooms,async stop(){clearInterval(timer);clearInterval(heartbeat);for(const set of peers.values())for(const ws of set)ws.terminate();await new Promise(r=>wss.close(r));rooms.clear();peers.clear();}};
}
