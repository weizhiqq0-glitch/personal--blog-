import {useEffect,useEffectEvent,useRef,useState} from 'react';
import {RoomConfiguration} from './RoomConfiguration';
import {RoomShare} from './RoomShare';
import {savedNickname,rememberNickname,forgetNickname,playerToken,roomIdentity} from '../../frontend/src/roomClient';
const storageKey='mowu-snake-room';
function saved(){try{const s=JSON.parse(sessionStorage.getItem(storageKey));return /^[A-Z0-9]{8}$/.test(s?.code)&&typeof s.name==='string'?s:null;}catch{return null;}}
export function Snake(){
 const [name,setName]=useState(()=>savedNickname()),[code,setCode]=useState(()=>new URLSearchParams(location.hash.split('?')[1]).get('room')||saved()?.code||''),[limit,setLimit]=useState(8),[privateRoom,setPrivateRoom]=useState(false),[room,setRoom]=useState(null),[status,setStatus]=useState('未连接'),[error,setError]=useState(''),[leaving,setLeaving]=useState(false);
 const socket=useRef(null),desired=useRef(null),mounted=useRef(false),retry=useRef(null),attempts=useRef(0),leaveTimer=useRef(null),lastDirection=useRef(null);
 function connect(info){
  clearTimeout(retry.current);const old=socket.current;socket.current=null;old?.close();if(!mounted.current)return;
  setStatus('连接中');setError('');const url=new URL('/api/snake/rooms/'+info.code,location.origin);url.protocol=location.protocol==='https:'?'wss:':'ws:';url.search=new URLSearchParams({player:playerToken(),name:info.name,...(info.create?{create:'1',limit:String(info.limit),private:info.private?'1':'0'}:{})});
  const ws=new WebSocket(url);socket.current=ws;
  ws.onmessage=e=>{if(!mounted.current||socket.current!==ws)return;const data=JSON.parse(e.data);
   if(data.left){desired.current=null;clearTimeout(leaveTimer.current);sessionStorage.removeItem(storageKey);socket.current=null;ws.close();setRoom(null);setStatus('未连接');setLeaving(false);return;}
   if(data.error){setError(data.error);return;}
   if(data.room){setRoom(data.room);setCode(data.room.code);setStatus('已连接');attempts.current=0;info.create=false;sessionStorage.setItem(storageKey,JSON.stringify({code:info.code,name:info.name}));}
  };
  ws.onerror=()=>{if(socket.current===ws&&mounted.current)setError('连接失败：检查房间码、人数上限和主机；本局已开始时仅原玩家可重连。');};
  ws.onclose=()=>{if(socket.current!==ws||!mounted.current)return;setStatus('已断开');setLeaving(false);clearTimeout(leaveTimer.current);if(desired.current&&attempts.current++<4)retry.current=setTimeout(()=>connect(desired.current),800*Math.min(attempts.current,3));};
 }
 const restore=useEffectEvent(()=>{const s=saved();if(s){desired.current={...s,create:false};connect(desired.current);}});
 useEffect(()=>{mounted.current=true;restore();return()=>{mounted.current=false;clearTimeout(retry.current);clearTimeout(leaveTimer.current);socket.current?.close();socket.current=null;};},[]);
 function enter(create){const nick=name.trim();if(!nick||nick.length>24){setError('请填写1—24字昵称');return;}const next=create?roomIdentity().replaceAll('-','').slice(0,8).toUpperCase():code.trim().toUpperCase();if(!/^[A-Z0-9]{8}$/.test(next)){setError('请输入8位房间码');return;}
  rememberNickname(nick);desired.current={code:next,name:nick,create,limit,private:privateRoom};attempts.current=0;connect(desired.current);
 }
 function send(action){const ws=socket.current;if(ws?.readyState!==WebSocket.OPEN){setError('连接已断开，请重新连接');return;}ws.send(JSON.stringify(action));}
 function turn(direction){if(room?.phase!=='playing'||!room.players.find(p=>p.id===room.self)?.alive)return;
  const key=room.tick+':'+direction;if(lastDirection.current===key)return;lastDirection.current=key;send({type:'turn',direction});
 }
 const handleKey=useEffectEvent(e=>{if(room?.phase!=='playing'||/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)||e.ctrlKey||e.metaKey||e.altKey)return;const d={ArrowUp:'up',w:'up',W:'up',ArrowDown:'down',s:'down',S:'down',ArrowLeft:'left',a:'left',A:'left',ArrowRight:'right',d:'right',D:'right'}[e.key];if(d){e.preventDefault();if(!e.repeat)turn(d);}});
 useEffect(()=>{const handler=e=>handleKey(e);window.addEventListener('keydown',handler);return()=>window.removeEventListener('keydown',handler);},[]);
 function leave(){if(leaving||!window.confirm('离开房间？正在对局时会立即淘汰；房主将移交给在线玩家。'))return;
  if(socket.current?.readyState!==WebSocket.OPEN){desired.current=null;clearTimeout(retry.current);socket.current?.close();socket.current=null;sessionStorage.removeItem(storageKey);setRoom(null);setStatus('未连接');return;}
  setLeaving(true);send({type:'leave'});leaveTimer.current=setTimeout(()=>{setLeaving(false);setError('尚未收到退出确认，可安全重试；断线时15秒后淘汰。');},2500);
 }
 const self=room?.players.find(p=>p.id===room.self),host=room?.host===room?.self,connected=status==='已连接';
 return <section className={"snake-page"+(room?" in-room":"")}><p className="eyebrow">MOWU ORIGINAL · LOCAL MULTIPLAYER</p><h1>同桌贪吃蛇</h1><p className="snake-intro">吃下一点，留下一条自己的路。2—8人同网对局。</p>
 <details><summary>规则与操作说明</summary><p>方向键 / WASD，手机点方向键。每份食物10分；禁止直接反向，每步只接受一次转向。撞墙、撞到任意蛇身即淘汰；多蛇同时进入同格共同淘汰。未增长的蛇尾本步会腾空；淘汰蛇身移除。最后存活者获胜，全灭为平局，淘汰后可观战。</p><p>断线最多保留15秒，蛇继续前进，刷新可重连；超时淘汰。主动退出立即淘汰，房主移交在线玩家。房间最多2小时，主机重启即清空。再来一局须重新准备。</p></details>
 <p role="status">{status}{room&&` · 第${room.round}局 · ${room.players.filter(p=>!p.departed).length}/${room.limit}人`}</p>{error&&<p role="alert" className="notice error">{error}</p>}
 {!room?<article><label>本局昵称<input value={name} onChange={e=>setName(e.target.value)} maxLength={24} autoComplete="nickname"/></label><div className="actions"><button onClick={()=>{forgetNickname();setName('');}}>清除已保存昵称</button></div><p className="muted">沿用临时昵称，保存7天。可填写账号昵称；独立局域网页面不读取博客登录或修改账号资料。</p><label>人数上限<select value={limit} onChange={e=>setLimit(Number(e.target.value))}>{[2,3,4,5,6,7,8].map(n=><option key={n} value={n}>{n}人</option>)}</select></label><label><input type="checkbox" checked={privateRoom} onChange={e=>setPrivateRoom(e.target.checked)}/>私密房间（不进列表）</label><button disabled={status==='连接中'} onClick={()=>enter(true)}>创建贪吃蛇房间</button><label>房间码<input value={code} onChange={e=>setCode(e.target.value.toUpperCase())} maxLength={8}/></label><button disabled={status==='连接中'} onClick={()=>enter(false)}>加入贪吃蛇房间</button></article>:<>
 <div className="snake-room-heading"><h2>房间 {room.code}</h2><button onClick={async()=>{try{await navigator.clipboard.writeText(room.code);}catch{setError('请手动复制上方房间码。');}}}>复制房间码</button></div>
 <RoomShare game="snake" code={room.code}/><div className="snake-layout"><div><div className="snake-board" tabIndex={0} role="group" aria-label="贪吃蛇棋盘，使用方向键或WASD控制"><svg viewBox={`0 0 ${room.width*10} ${room.height*10}`} aria-label="实时对局棋盘" role="img"><defs><pattern id="snake-grid" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M10 0H0V10" fill="none" stroke="currentColor" strokeWidth=".3"/></pattern></defs><rect width="320" height="240" fill="url(#snake-grid)" opacity=".15"/>{room.food.map((f,i)=><circle key={i} cx={f.x*10+5} cy={f.y*10+5} r="2.7" fill="var(--accent)"/>)}{room.players.flatMap(p=>p.body.map((b,i)=><rect key={p.id+':'+i} x={b.x*10+.7} y={b.y*10+.7} width="8.6" height="8.6" rx={i===0?'2.5':'1'} fill={p.color} stroke={i===0&&p.id===room.self?'var(--ink)':'none'} strokeWidth="1.4"/>))}</svg></div>
 {room.phase==='playing'&&<p>{self?.alive?'你的蛇以墨色轮廓标记头部，请控制方向。':'你已淘汰，正在观战。'}</p>}
 <div className="snake-controls" aria-label="方向控制">{[['up','↑'],['left','←'],['down','↓'],['right','→']].map(([d,label])=><button key={d} aria-label={'向'+({up:'上',left:'左',down:'下',right:'右'}[d])} disabled={!connected||room.phase!=='playing'||!self?.alive} onClick={()=>turn(d)}>{label}</button>)}</div></div>
 <aside><h3>本局玩家与得分</h3><ul className="snake-scores">{room.players.map(p=><li key={p.id}><span className="snake-marker" style={{background:p.color}}/><strong>{p.name}{p.id===room.self?'（你）':''}</strong><span>{p.score}分 · {p.id===room.host?'房主 · ':''}{p.departed?'已退出':!p.online?'断线':room.phase==='lobby'?(p.ready?'已准备':'未准备'):p.alive?'存活':p.reason||'已淘汰'}</span></li>)}</ul></aside></div>
 {host&&room.phase==='lobby'&&<RoomConfiguration key={room.limit+':'+room.private} room={room} min={2} max={8} onConfigure={send}/>}
 {room.phase==='lobby'&&<div className="actions"><button disabled={!connected} onClick={()=>send({type:'ready'})}>{self?.ready?'取消准备':'准备'}</button>{host&&<button disabled={!connected||room.players.length<2||!room.players.every(p=>p.ready&&p.online)} onClick={()=>send({type:'start'})}>开始对局</button>}</div>}
 {room.result&&<article className="snake-result"><h2>{room.result.draw?'本局平局':`${room.players.find(p=>p.id===room.result.winner)?.name} 获胜`}</h2><ol>{room.result.ranking.map(p=><li key={p.id}>第{p.rank}名 · {p.name} · {p.score}分{p.winner?' · 胜者':''}</li>)}</ol><p>胜者优先，其余按得分排序；同分并列。</p>{host&&<button disabled={!connected} onClick={()=>send({type:'restart'})}>再来一局</button>}</article>}
 <div className="actions"><button disabled={leaving} onClick={leave}>{leaving?'正在退出…':'离开房间'}</button>{!connected&&<button onClick={()=>{attempts.current=0;connect(desired.current);}}>重新连接</button>}</div></>}
 </section>;
}
