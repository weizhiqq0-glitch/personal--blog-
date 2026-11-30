import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { forgetLanRoom, forgetNickname, rememberLanRoom, rememberNickname, roomIdentity, roomUrl, savedLanRoom, savedNickname } from './roomClient';
import './PersonalTools.css';
import {RoomConfiguration} from '../../lan-games/client/RoomConfiguration';
import {RoomShare} from '../../lan-games/client/RoomShare';
export function Undercover({user,lan=false}) {
  const [name,setName]=useState(()=>savedNickname()||user?.username||''),[code,setCode]=useState(()=>lan?(new URLSearchParams(location.hash.split('?')[1]).get('room')||savedLanRoom()?.code||''):'');
  const [room,setRoom]=useState(null),[error,setError]=useState(''),[connection,setConnection]=useState('未连接');
  const [roomLimit,setRoomLimit]=useState(10),[privateRoom,setPrivateRoom]=useState(false);
  const [leaving,setLeaving]=useState(false),leaveRequest=useRef(null);
  const lastSend=useRef(0), sendTimer=useRef(null);
  const socket=useRef(null),desired=useRef(null),timer=useRef(null),mounted=useRef(false),retry=useRef(0);
  function clearLeave() { clearTimeout(leaveRequest.current?.timeout);leaveRequest.current=null;setLeaving(false); }
  function finishLeave(current) {
    if(leaveRequest.current?.socket!==current)return;
    clearLeave();desired.current=null;clearTimeout(timer.current);clearTimeout(sendTimer.current);sendTimer.current=null;
    socket.current=null;current.close();setRoom(null);setConnection('未连接');setError('');
    if(lan)forgetLanRoom();
  }
  function connect(info) {
    clearTimeout(timer.current);clearTimeout(sendTimer.current);sendTimer.current=null;lastSend.current=0;
    const previous=socket.current;socket.current=null;previous?.close();
    if(!mounted.current)return;
    setConnection('连接中…');
    const current=new WebSocket(roomUrl(info.code,info.name,info.create,info));socket.current=current;
    current.onmessage=event=>{
      if(socket.current!==current||!mounted.current)return;
      const data=JSON.parse(event.data);
      if(data.left){finishLeave(current);return;}
      if(data.error){if(leaveRequest.current?.socket===current)clearLeave();setError(data.error);return;}
      setRoom(data.room);setCode(data.room.code);setConnection('已连接');setError('');retry.current=0;
      desired.current={...info,create:false};
      if(lan)rememberLanRoom(info);
    };
    current.onerror=()=>{if(socket.current===current&&mounted.current)setError(lan?'局域网连接失败：确认主机仍在运行、地址/房间码正确，设备处于同一网络；访客Wi-Fi或AP隔离可能阻止互访。':'房间连接失败，请检查房间码及服务状态。');};
    current.onclose=event=>{
      if(socket.current!==current||!mounted.current)return;
      if(leaveRequest.current?.socket===current){
        if(event.code===1000&&event.reason==='已离开'){finishLeave(current);return;}
        clearLeave();setError('未收到退出确认，仍保留房间信息。恢复连接后可重新退出。');
      }
      setConnection('已断开');
      if(desired.current&&retry.current++<3)timer.current=setTimeout(()=>connect(desired.current),1000*retry.current);
    };
  }
  const restoreConnection=useEffectEvent(()=>{
    const saved=lan&&savedLanRoom();if(saved){desired.current={...saved,create:false};connect(desired.current);}
  });
  useEffect(()=>{
    mounted.current=true;
    restoreConnection();
    return()=>{mounted.current=false;desired.current=null;clearTimeout(timer.current);clearTimeout(sendTimer.current);clearTimeout(leaveRequest.current?.timeout);socket.current?.close();};
  },[]);
  function enter(create) {
    if(!name.trim()||name.trim().length>24){setError('请填写1—24字昵称。');return;}
    const next=create?roomIdentity().replaceAll('-','').slice(0,8).toUpperCase():code.trim().toUpperCase();
    if(!/^[A-Z0-9]{8}$/.test(next)){setError('请填写8位房间码。');return;}
    rememberNickname(name.trim());const info={code:next,name:name.trim(),create,limit:roomLimit,private:privateRoom};desired.current=info;retry.current=0;connect(info);
  }
  function send(action) {
    if(leaveRequest.current)return;
    if(socket.current?.readyState!==WebSocket.OPEN){setError('连接已断开，请重新连接。');return;}
    if (sendTimer.current) return;
    const target = socket.current, wait = Math.max(0, 130 - (Date.now() - lastSend.current));
    const transmit = () => { sendTimer.current = null; if (socket.current === target && target.readyState === WebSocket.OPEN) { lastSend.current = Date.now(); target.send(JSON.stringify(action)); } };
    if (wait) sendTimer.current = setTimeout(transmit, wait); else transmit();
  }
  function leave() {
    if(leaveRequest.current)return;
    if(!window.confirm('离开当前房间？房主离开时会自动移交。'))return;
    const current=socket.current;
    if(current?.readyState!==WebSocket.OPEN){setError('连接已断开，尚未退出。请恢复连接后重试。');return;}
    clearTimeout(timer.current);clearTimeout(sendTimer.current);sendTimer.current=null;
    setLeaving(true);setError('');
    // The timeout reports failure only; it never pretends that storage was updated.
    leaveRequest.current={socket:current,timeout:setTimeout(()=>{
      if(!mounted.current||leaveRequest.current?.socket!==current)return;
      clearLeave();setError('退出确认超时，仍保留房间信息。请重试退出或恢复连接。');
    },5000)};
    try{current.send(JSON.stringify({type:'leave'}));}
    catch{clearLeave();setError('退出消息未发出，仍保留房间信息。请恢复连接后重试。');}
  }
  const self=room?.self,host=room?.host===self?.id;
  return <section className="undercover-page"><header><p className="eyebrow">PLAY TOGETHER</p><h1>谁是卧底</h1><p>4—10人 · 每人轮流口头描述自己的词，再投票。平票无人出局，继续下一轮。卧底被投出则平民胜；剩两人仍有卧底则卧底胜。</p></header>
    {error&&<p role="alert" className="notice error">{error}</p>}
    {!room?<div className="paper-card room-entry"><label>本局昵称<input value={name} maxLength={24} onChange={e=>setName(e.target.value)}/></label><p className="muted">临时昵称在此浏览器保留7天，不修改账号资料。房间最多保留2小时；不支持文字或语音聊天。{lan&&'主机停止或重启会清空所有房间；不同IP和端口的昵称/凭证互相独立，无需博客登录。'}</p>{user&&<button onClick={()=>setName(user.username)}>使用账号昵称</button>}<div className="actions"><button onClick={()=>{forgetNickname();setName('');}}>清除已存昵称</button><label>房间人数上限<select value={roomLimit} onChange={e=>setRoomLimit(Number(e.target.value))}>{[4,5,6,7,8,9,10].map(n=><option key={n}>{n}</option>)}</select></label><label><input type="checkbox" checked={privateRoom} onChange={e=>setPrivateRoom(e.target.checked)}/>私密房间（不进列表）</label><button onClick={()=>enter(true)}>创建房间</button></div><label>房间码<input value={code} maxLength={8} onChange={e=>setCode(e.target.value.toUpperCase())}/></label><button onClick={()=>enter(false)}>加入房间</button></div>:
      <div className="paper-card"><h2>房间 {room.code}</h2>{lan&&<RoomShare game="undercover" code={room.code}/>}<p>第{room.round||1}轮 · {connection} · {room.phase==='lobby'?'等待准备':room.phase==='describe'?'轮流描述':room.phase==='vote'?'投票中':'本局结束'}</p><ul className="room-players">{room.players.map(p=><li key={p.id}>{p.name}{p.id===room.host?' · 房主':''}{!p.alive?' · 已出局':p.ready?' · 已准备':''}{room.turn===p.id?' · 正在描述':''}{room.phase==='vote'&&self.alive&&p.alive&&p.id!==self.id&&<button onClick={()=>send({type:'vote',target:p.id})}>投给 {p.name}</button>}</li>)}</ul>
      {lan&&host&&room.phase==='lobby'&&<RoomConfiguration key={room.limit+':'+room.private} room={room} min={4} max={10} onConfigure={send}/>}
      {room.phase==='lobby'?<div className="actions"><button onClick={()=>send({type:'ready'})}>准备 / 取消准备</button>{host&&<button onClick={()=>send({type:'start'})}>开始游戏</button>}</div>:room.phase!=='ended'&&<p className="room-word">你的词语：<strong>{self.word}</strong> · 不要展示给其他玩家</p>}
      {room.turn===self.id&&<button onClick={()=>send({type:'next'})}>我已描述，下一位</button>}
      {room.phase==='vote'&&<p>已收到 {room.votes} 票</p>}
      {room.result&&<><h3>{room.result.winner}获胜</h3><ul>{room.result.players.map((p,i)=><li key={i}>{p.name} · {p.word} · {p.undercover?'卧底':'平民'}</li>)}</ul>{host&&<button onClick={()=>send({type:'restart'})}>再来一局</button>}</>}
      <div className="actions"><button disabled={leaving} onClick={leave}>{leaving?'正在退出…':'离开房间'}</button>{connection==='已断开'&&<button onClick={()=>{retry.current=0;connect(desired.current);}}>重新连接</button>}</div></div>}
  </section>;
}
