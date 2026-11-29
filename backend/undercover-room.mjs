const PAIRS = [['咖啡','奶茶'],['火锅','烧烤'],['月亮','太阳'],['图书馆','书店'],['耳机','音箱'],['樱花','桃花']];
const fail = message => { throw Error(message); };
export function playerView(room, id) {
  const self = room.players.find(player => player.id === id);
  return { code:room.code, phase:room.phase, round:room.round, host:room.host, turn:room.turn,
    players:room.players.map(player => ({id:player.id,name:player.name,ready:player.ready,alive:player.alive})),
    self:self && {id:self.id,word:room.phase==='lobby'?'':self.word,alive:self.alive},
    votes: Object.keys(room.votes || {}).length, result:room.phase==='ended' ? room.result : null };
}
export function roomAction(room, id, action) {
  const player = room.players.find(p => p.id === id);
  if (!player) fail('玩家身份无效。');
  const host = () => { if (room.host !== id) fail('仅房主可以执行。'); };
  if (action.type === 'leave') {
    room.players = room.players.filter(p => p.id !== id);
    if (room.host === id) room.host = room.players[0]?.id;
    if (['describe','vote'].includes(room.phase)) endRound(room);
    return;
  }
  if (action.type === 'ready') {
    if (room.phase !== 'lobby') fail('游戏已开始。');
    player.ready = !player.ready; return;
  }
  if (action.type === 'restart') {
    host(); if(room.phase!=='ended') fail('本局尚未结束。');
    room.phase='lobby';room.votes={};room.result=null;room.players.forEach(p=>{p.ready=false;p.alive=true;delete p.word;delete p.undercover;});return;
  }
  if (action.type === 'start') {
    host();
    if (room.phase !== 'lobby' || room.players.length<4 || room.players.length>10 || room.players.some(p=>!p.ready)) fail('需要4—10人且全部准备。');
    const pair=PAIRS[Math.floor(Math.random()*PAIRS.length)], chosen=new Uint32Array(1);crypto.getRandomValues(chosen);
    const index=chosen[0]%room.players.length;
    room.players.forEach((p,i)=>{p.alive=true;p.undercover=i===index;p.word=pair[i===index?1:0];});
    room.phase='describe';room.round=1;room.turn=room.players[0].id;room.votes={};return;
  }
  if (action.type === 'next') {
    if(room.phase!=='describe'||room.turn!==id||!player.alive) fail('还没轮到你。');
    const live=room.players.filter(p=>p.alive), index=live.findIndex(p=>p.id===id);
    if(index===live.length-1){room.phase='vote';room.turn=null;}else room.turn=live[index+1].id;
    return;
  }
  if (action.type === 'vote') {
    if(room.phase!=='vote'||!player.alive||room.votes[id]) fail('当前不能投票。');
    if(!room.players.some(p=>p.id===action.target&&p.alive)||action.target===id) fail('投票目标无效。');
    room.votes[id]=action.target;
    if(Object.keys(room.votes).length===room.players.filter(p=>p.alive).length){
      const counts={};Object.values(room.votes).forEach(target=>counts[target]=(counts[target]||0)+1);
      const max=Math.max(...Object.values(counts)),top=Object.keys(counts).filter(k=>counts[k]===max);
      if(top.length===1)room.players.find(p=>p.id===top[0]).alive=false;
      endRound(room);
    }
    return;
  }
  fail('未知操作。');
}
function endRound(room) {
  const live=room.players.filter(p=>p.alive), undercover=live.filter(p=>p.undercover).length;
  if(!undercover||live.length<=2){
    room.phase='ended';room.turn=null;
    room.result={winner:undercover?'卧底':'平民',players:room.players.map(p=>({name:p.name,word:p.word,undercover:p.undercover}))};
  }else {room.round++;room.phase='describe';room.turn=live[0].id;room.votes={};}
}
export class UndercoverRoom {
  constructor(ctx) { this.ctx=ctx;this.tail=Promise.resolve(); }
  async fetch(request) {
    const task=this.tail.then(()=>this.handle(request));this.tail=task.catch(()=>{});return task;
  }
  async handle(request) {
    if(request.headers.get('Upgrade')!=='websocket')return new Response('WebSocket required',{status:426});
    const url=new URL(request.url);
    const origin=request.headers.get('Origin');
    if(origin && new URL(origin).host!==url.host && origin!=='https://weizhiqq0-glitch.github.io' && !['127.0.0.1','localhost'].includes(new URL(origin).hostname)) return new Response('Origin rejected',{status:403});
    const token=url.searchParams.get('player'),name=url.searchParams.get('name')?.trim(),code=url.pathname.split('/').at(-1);
    if(!/^[a-f0-9-]{36}$/.test(token||'')||!name||name.length>24)return new Response('玩家信息无效',{status:400});
    const id=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)))].map(x=>x.toString(16).padStart(2,'0')).join('');
    let room=await this.ctx.storage.get('room');
    if(room&&Date.now()>room.expires)return new Response('房间已过期',{status:410});
    if(!room){
      if(url.searchParams.get('create')!=='1')return new Response('房间不存在',{status:404});
      room={code,phase:'lobby',players:[],host:id,votes:{},round:0,expires:Date.now()+7200000};
    }
    if(!room.players.some(p=>p.id===id)){
      if(room.phase!=='lobby'||room.players.length>=10)return new Response('房间已开始或已满',{status:409});
      room.players.push({id,name,ready:false,alive:true});
    }
    await this.ctx.storage.put('room',room);await this.ctx.storage.setAlarm(room.expires);
    const pair=new WebSocketPair(),client=pair[0],server=pair[1];
    for(const socket of this.ctx.getWebSockets(id))socket.close(1000,'已在新连接恢复');
    this.ctx.acceptWebSocket(server,[id]);await this.broadcast(room);
    return new Response(null,{status:101,webSocket:client});
  }
  webSocketMessage(socket,message) {
    const task=this.tail.then(async()=>{
      const [id]=this.ctx.getTags(socket),room=await this.ctx.storage.get('room');
      try{
        if(!room||Date.now()>room.expires)throw Error('房间已过期。');
        if(typeof message!=='string'||message.length>512)throw Error('消息过长。');
        const action=JSON.parse(message),now=Date.now(),last=socket.deserializeAttachment()?.last||0;
        // Leaving only removes this authenticated connection's player. It must
        // not be dropped just because a ready/vote message preceded it.
        if(action.type!=='leave'&&now-last<100)throw Error('操作过快，请稍候。');
        socket.serializeAttachment({last:now});
        roomAction(room,id,action);await this.ctx.storage.put('room',room);
        if(action.type==='leave'){
          // A peer can disconnect after the write. Still notify the remaining
          // clients even when the acknowledgement cannot reach that peer.
          try{socket.send(JSON.stringify({left:true}));socket.close(1000,'已离开');}catch{}
        }
        await this.broadcast(room);
      }catch(e){try{socket.send(JSON.stringify({error:e.message}));}catch{}}
    });this.tail=task.catch(()=>{});return task;
  }
  async broadcast(room) {
    for(const socket of this.ctx.getWebSockets()){
      const [id]=this.ctx.getTags(socket);
      try{socket.send(JSON.stringify({room:playerView(room,id)}));}catch{}
    }
  }
  async alarm() { for(const socket of this.ctx.getWebSockets())socket.close(1000,'房间已过期');await this.ctx.storage.deleteAll(); }
  webSocketClose(socket) {
    // Complete the close handshake so browsers can reconnect promptly. A
    // transport disconnect is still not an authenticated permanent leave.
    try{socket.close(1000,'连接已关闭');}catch{}
    const task=this.tail.then(async()=>{
      const [id]=this.ctx.getTags(socket),room=await this.ctx.storage.get('room');
      if(!room||room.host!==id)return;
      const connected=this.ctx.getWebSockets().filter(s=>s!==socket&&s.readyState===1).map(s=>this.ctx.getTags(s)[0]);
      const next=room.players.find(p=>connected.includes(p.id));
      if(next&&next.id!==id){room.host=next.id;await this.ctx.storage.put('room',room);await this.broadcast(room);}
    });this.tail=task.catch(()=>{});return task;
  }
  webSocketError() {}
}
export async function routeRooms(request,env) {
  const url=new URL(request.url);
  if(!/^\/api\/rooms\/[A-Z0-9]{8}$/.test(url.pathname))return null;
  if(!env.GAME_ROOMS)return Response.json({error:'联网房间尚未启用。'},{status:503});
  return env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName(url.pathname)).fetch(request);
}

export default { async fetch(request, env) { return await routeRooms(request, env) || new Response('Not found', {status:404}); } };
