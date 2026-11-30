import {useEffect,useRef,useState} from 'react';import {Avatar} from './Avatar';import {SettingsOverlay} from './SettingsDock';
export function AvatarMenu({user,staff,busy,onLogout,showAuth,settings}){
 const [open,setOpen]=useState(false),[dialog,setDialog]=useState(false);const trigger=useRef(null),root=useRef(null),first=useRef(null),wasDialog=useRef(false),restore=useRef(true);
 useEffect(()=>{if(!dialog&&wasDialog.current&&restore.current)trigger.current?.focus();wasDialog.current=dialog;},[dialog]);
 function close(focus=true){setOpen(false);if(focus)trigger.current?.focus();}
 useEffect(()=>{if(open)first.current?.focus();const outside=e=>{if(root.current&&!root.current.contains(e.target))setOpen(false);};document.addEventListener('pointerdown',outside);return()=>document.removeEventListener('pointerdown',outside);},[open]);
 return <div ref={root} className="avatar-navigation"><button ref={trigger} className="avatar-menu-trigger" aria-label="打开头像菜单" aria-expanded={open} aria-haspopup="menu" onClick={()=>setOpen(v=>!v)}><Avatar id={user?.id} name={user?.username||'访客'} version={user?.avatarVersion}/><span>{user?.username||'访客'}</span></button>
 {open&&<div className="avatar-menu" role="menu" aria-label="账号菜单" onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();close();}if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();const nodes=[...e.currentTarget.querySelectorAll('[role=menuitem]')],index=nodes.indexOf(document.activeElement),next=e.key==='Home'?0:e.key==='End'?nodes.length-1:(index+(e.key==='ArrowDown'?1:-1)+nodes.length)%nodes.length;nodes[next]?.focus();}}}>
 {!user&&<><button ref={first} role="menuitem" disabled={busy} onClick={()=>{close(false);showAuth('login');}}>登录</button><button role="menuitem" disabled={busy} onClick={()=>{close(false);showAuth('register');}}>注册</button></>}
 <button ref={user?first:undefined} role="menuitem" onClick={()=>{close(false);restore.current=true;setDialog(true);}}>{user?'我的设置':'外观设置'}</button>
 {staff&&<a role="menuitem" href="#/admin" onClick={()=>close(false)}>管理后台</a>}{user&&<button role="menuitem" disabled={busy} onClick={()=>{close(false);onLogout();}}>退出登录</button>}</div>}
 {dialog&&<SettingsOverlay {...settings} onClose={()=>setDialog(false)} onLogin={()=>{restore.current=false;setDialog(false);showAuth('login');}} onSaved={text=>{setDialog(false);settings.onSaved?.(text);}}/>}</div>;
}
