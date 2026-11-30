import {useState} from 'react';
export function RoomConfiguration({room,min,max,onConfigure}){
 const [limit,setLimit]=useState(room.limit||max),[privateRoom,setPrivateRoom]=useState(!!room.private);
 return <details><summary>房主玩法设置</summary><form onSubmit={e=>{e.preventDefault();onConfigure({type:'configure',limit,private:privateRoom});}}><label>人数上限<select value={limit} onChange={e=>setLimit(Number(e.target.value))}>{Array.from({length:max-min+1},(_,i)=>i+min).map(n=><option key={n}>{n}</option>)}</select></label><label><input type="checkbox" checked={privateRoom} onChange={e=>setPrivateRoom(e.target.checked)}/>私密房间</label><p>保存后所有玩家需重新准备；人数上限不能低于当前人数。开局后设置锁定。</p><button>保存房间设置</button></form></details>;
}
