import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import {RoleAuthorization} from './RoleAuthorization';
export function RolePermissions() {
  const [data,setData]=useState(null), [busy,setBusy]=useState(false), [message,setMessage]=useState('');
  const saved = useRef(null), pending = useRef(false);
  useEffect(()=>{const controller=new AbortController();api('/management/role-policy',{signal:controller.signal}).then(value=>{if(!controller.signal.aborted){saved.current={...value.enabled};setData(value);}}).catch(e=>{if(!controller.signal.aborted)setMessage(e.message);});return()=>controller.abort();},[]);
  function preset(mode){setData(current=>({...current,enabled:Object.fromEntries(Object.keys(current.permissions).map(key=>[key,mode==='readonly'?key!=='comment.create':mode==='all']))}));}
  async function save(){
    if(pending.current||!saved.current)return;
    const enabled={...data.enabled};
    const changes=Object.entries(data.permissions).filter(([key])=>saved.current[key]!==enabled[key]).map(([key,label])=>label+'：'+(saved.current[key]?'允许':'禁用')+' → '+(enabled[key]?'允许':'禁用'));
    if(!changes.length){setMessage('没有待保存的变更');return;}
    const disabling=Object.keys(enabled).some(key=>saved.current[key]&&!enabled[key]);
    if(!window.confirm((disabling?'高风险操作：关闭普通用户权限':'确认修改普通用户权限')+'\n影响：所有已验证普通用户；管理员、站主和未登录访客不受影响。\n'+changes.join('\n')+'\n统一禁用优先于个人授权，下一次请求立即生效；恢复不会清除个人限制。\n确认保存以上变更？'))return;
    const payload=JSON.stringify({enabled,version:data.version});pending.current=true;setBusy(true);setMessage('');
    try{const result=await api('/management/role-policy',{method:'PUT',body:payload});saved.current={...result.enabled};setData(current=>({...current,enabled:result.enabled,version:result.version}));setMessage(result.message);}catch(e){setMessage(e.message);try{const current=await api('/management/role-policy');saved.current={...current.enabled};if(current.version!==data.version){setData(current);setMessage(e.message+'；服务端版本已改变，已重新读取，请重新核对后确认。');}}catch(readError){setMessage(e.message+'；重新读取失败：'+readError.message);}}finally{pending.current=false;setBusy(false);}
  }
  return <><RoleAuthorization/><section className="admin-role-policy"><div className="admin-section-heading"><div><p className="admin-eyebrow">用户与权限 / 站主专属</p><h2>普通用户权限</h2></div></div><p className="muted">仅站主可查看与修改。适用于所有已验证普通用户，管理员、站主与未登录访客不受这些开关影响。统一禁用优先于个人授权；恢复默认不会清除账号单独的限制。</p>{message&&<p className="notice" role="status">{message}</p>}{!data&&!message&&<p role="status" className="admin-read-status">正在读取普通用户权限…</p>}{data&&<fieldset className="admin-policy-fields" disabled={busy}><legend>统一功能开关</legend><div className="admin-policy-presets"><p>预设仅修改本页草稿，确认保存后才会生效。</p><div className="actions"><button onClick={()=>preset('all')}>一键恢复默认（全部开启）</button><button onClick={()=>preset('readonly')}>一键只读</button><button onClick={()=>preset('none')}>全部禁用</button></div></div>{Object.entries(data.permissions).map(([key,label])=><label className="permission-row" key={key}><span>{label}</span><input type="checkbox" checked={data.enabled[key]} onChange={e=>setData({...data,enabled:{...data.enabled,[key]:e.target.checked}})}/><span>{data.enabled[key]?'允许':'禁用'}</span></label>)}<p className="admin-policy-draft">当前开关是本页编辑草稿，只有确认保存后才会生效；保存前会列出实际变更供核对。</p><p className="muted">选择预设或调整开关后，点击保存生效。这里不授予普通用户后台管理身份。</p><button className="primary-button" onClick={save}>{busy?'保存中…':'保存统一权限'}</button></fieldset>}</section></>;
}
