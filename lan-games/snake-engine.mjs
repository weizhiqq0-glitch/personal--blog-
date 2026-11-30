// Original MOWU LAN snake rules. No browser-supplied position, score or winner is trusted.
export const WIDTH=32, HEIGHT=24, STEP_MS=180;
export const COLORS=['#a53e35','#286d85','#65783b','#8a5891','#b36b23','#327f70','#5e64a1','#8a654a'];
const dirs={up:[0,-1],down:[0,1],left:[-1,0],right:[1,0]};
const cell=p=>p.x+','+p.y;
export function createSnakeRoom(code,host,limit=8,now=Date.now()){
 if(!Number.isInteger(limit)||limit<2||limit>8)throw Error('人数上限必须为2—8人');
 return {code,host,limit,phase:'lobby',players:[],food:[],tick:0,round:0,result:null,expires:now+7200000,width:WIDTH,height:HEIGHT,nextStep:0};
}
export function joinSnake(room,id,name,now=Date.now()){
 let p=room.players.find(x=>x.id===id);
 if(p?.departed)throw Error('你已退出本局，请等待下一局');
 if(!p){if(room.phase!=='lobby')throw Error('本局已开始，请等待下一局');if(room.players.length>=room.limit)throw Error('房间人数已满');
 p={id,name,ready:false,online:true,alive:false,score:0,body:[],dir:'right',queued:null,departed:false,color:COLORS[room.players.length]};room.players.push(p);}
 p.online=true;p.disconnectedAt=null;room.host ||= id;room.updated=now;return p;
}
export function replenishFood(room,random=Math.random){
 const occupied=new Set(room.players.filter(p=>p.alive).flatMap(p=>p.body.map(cell)));room.food.forEach(f=>occupied.add(cell(f)));
 const free=[];for(let y=0;y<HEIGHT;y++)for(let x=0;x<WIDTH;x++)if(!occupied.has(x+','+y))free.push({x,y});
 while(room.food.length<6&&free.length){const i=Math.min(free.length-1,Math.floor(random()*free.length));room.food.push(free.splice(i,1)[0]);}
}
function finish(room){
 if(room.phase!=='playing')return;
 const alive=room.players.filter(p=>p.alive);if(alive.length>1)return;
 room.phase='ended';const winner=alive[0]?.id||null;
 const ordered=[...room.players].sort((a,b)=>Number(b.id===winner)-Number(a.id===winner)||b.score-a.score);
 const ranks=ordered.map((p,i)=>({id:p.id,name:p.name,score:p.score,winner:p.id===winner,rank:i&&p.id!==winner&&ordered[i-1].id!==winner&&p.score===ordered[i-1].score?null:i+1}));
 ranks.forEach((p,i)=>{if(p.rank===null)p.rank=ranks[i-1].rank;});room.result={winner,draw:!winner,ranking:ranks};
}
export function snakeAction(room,id,action,now=Date.now()){
 const p=room.players.find(x=>x.id===id&&!x.departed);if(!p)throw Error('不在此房间');
 if(action.type==='leave'){p.departed=true;p.online=false;p.ready=false;p.alive=false;p.body=[];if(room.phase==='lobby')room.players=room.players.filter(x=>x!==p);transferHost(room,id);finish(room);return;}
 if(action.type==='ready'){if(room.phase!=='lobby')throw Error('只能在等待时准备');p.ready=!p.ready;return;}
 if(action.type==='start'){
  if(id!==room.host)throw Error('只有房主可以开始');
  if(room.phase!=='lobby'||room.players.length<2||!room.players.every(x=>x.ready&&x.online))throw Error('至少2人且所有人在线并准备后才能开始');
  const spawns=[[5,5,'right'],[26,18,'left'],[26,5,'down'],[5,18,'up'],[15,5,'down'],[16,18,'up'],[5,11,'right'],[26,12,'left']];
  room.players.forEach((x,i)=>{const [sx,sy,dir]=spawns[i],[dx,dy]=dirs[dir];Object.assign(x,{alive:true,score:0,dir,queued:null,body:[0,1,2].map(k=>({x:sx-dx*k,y:sy-dy*k})),reason:null});});
  room.phase='playing';room.tick=0;room.round++;room.result=null;room.food=[];room.nextStep=now+STEP_MS;replenishFood(room);return;
 }
 if(action.type==='turn'){
  if(room.phase!=='playing'||!p.alive)throw Error('当前不能转向');if(!dirs[action.direction])throw Error('方向无效');
  const a=dirs[p.dir],b=dirs[action.direction];if(a[0]+b[0]===0&&a[1]+b[1]===0)throw Error('不能直接反向');
  if(p.queued&&p.queued!==action.direction)throw Error('本步已有转向，请稍候');p.queued=action.direction;return;
 }
 if(action.type==='restart'){
  if(id!==room.host||room.phase!=='ended')throw Error('只有房主可在结算后再来一局');
  room.players=room.players.filter(x=>!x.departed&&x.online);room.players.forEach(x=>Object.assign(x,{ready:false,alive:false,score:0,body:[],queued:null}));room.phase='lobby';room.result=null;room.food=[];return;
 }
 throw Error('未知操作');
}
export function transferHost(room,id){if(room.host===id)room.host=room.players.find(x=>x.id!==id&&x.online&&!x.departed)?.id||null;}
export function disconnectSnake(room,id,now=Date.now()){
 const p=room.players.find(x=>x.id===id);if(!p||p.departed)return;p.online=false;p.disconnectedAt=now;p.ready=false;transferHost(room,id);
}
export function tickSnake(room,now=Date.now(),random=Math.random){
 // Lobby slots are released after the same reconnect grace as in-game players.
 room.players=room.players.filter(p=>room.phase!=='lobby'||p.online||now-p.disconnectedAt<15000);
 if(room.phase!=='playing'||now<room.nextStep)return false;
 room.nextStep=now+STEP_MS;room.tick++;
 for(const p of room.players)if(p.alive&&!p.online&&now-p.disconnectedAt>=15000){p.alive=false;p.body=[];p.reason='断线超时';}
 const movers=room.players.filter(p=>p.alive),plans=new Map(),targets=new Map();
 for(const p of movers){p.dir=p.queued||p.dir;p.queued=null;const [dx,dy]=dirs[p.dir],head={x:p.body[0].x+dx,y:p.body[0].y+dy};
  const grows=room.food.some(f=>cell(f)===cell(head));plans.set(p.id,{head,grows});const key=cell(head);targets.set(key,(targets.get(key)||0)+1);}
 // A non-growing tail vacates this tick. Every other old body cell remains an obstacle.
 const occupied=new Set(movers.flatMap(p=> (plans.get(p.id).grows?p.body:p.body.slice(0,-1)).map(cell)));
 const eaten=new Set();
 for(const p of movers){const {head,grows}=plans.get(p.id),key=cell(head);
  if(head.x<0||head.y<0||head.x>=WIDTH||head.y>=HEIGHT||occupied.has(key)||targets.get(key)>1){p.alive=false;p.reason='碰撞淘汰';}
  else{p.body.unshift(head);if(grows){p.score+=10;eaten.add(key);}else p.body.pop();}}
 room.food=room.food.filter(f=>!eaten.has(cell(f)));for(const p of room.players)if(!p.alive)p.body=[];
 replenishFood(room,random);finish(room);return true;
}
export function snakeView(room,id){return {code:room.code,host:room.host,limit:room.limit,private:!!room.private,phase:room.phase,width:WIDTH,height:HEIGHT,stepMs:STEP_MS,tick:room.tick,round:room.round,food:room.food,result:room.result,self:id,
 players:room.players.map(({id,name,ready,online,alive,score,body,color,reason,departed})=>({id,name,ready,online,alive,score,body,color,reason,departed}))};}
