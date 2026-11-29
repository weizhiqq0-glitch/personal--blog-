import {useState} from 'react';
export function LanGameConnection({user}){
 const [address,setAddress]=useState(''),[message,setMessage]=useState('');
 let target='';try{const u=new URL(address);const h=u.hostname;if(u.protocol==='http:'&&u.pathname==='/'&&!u.username&&!u.password&&!u.search&&!u.hash&&(/^(localhost|127\.0\.0\.1)$/.test(h)||/^10\.\d+\.\d+\.\d+$/.test(h)||/^192\.168\.\d+\.\d+$/.test(h)||/^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(h)))target=u.origin;}catch{}
 return <section className="article-card panel"><p className="eyebrow">PLAY TOGETHER · 同网联机</p><h1>局域网游戏</h1><p>一台Windows电脑双击“启动局域网游戏.cmd”，选择Wi-Fi或有线网卡，其他设备直接打开启动窗口显示的主机IP和端口。</p><p>无需博客注册或外网。localhost只表示你当前这台设备；不要把它发给其他手机。主机停止或重启后两款游戏房间清空。</p><p>启动包中选择“谁是卧底”（4—10人）或“同桌贪吃蛇”（本站自研，2—8人）。贪吃蛇房主可设置人数，朋友凭房间码加入，全员准备后开局；无需安装旧版Go游戏。</p><label>主机局域网地址<input type="url" value={address} onChange={e=>{setAddress(e.target.value);setMessage('');}} placeholder="http://192.168.1.20:8790"/></label>{target?<div className="actions"><a href={target} target="_blank" rel="noopener noreferrer">在独立标签页打开游戏 ↗</a><button onClick={async()=>{try{await navigator.clipboard.writeText(target);setMessage('地址已复制');}catch{setMessage('无法自动复制，请手动选择上方地址复制。');}}}>复制地址</button></div>:<p>请输入主机显示的完整HTTP私有IP地址与端口。</p>}{message&&<p role="status">{message}</p>}
 {user&&<p>你的账号昵称是“{user.username}”。局域网页面不请求博客登录，可自行填写该昵称或临时昵称，不修改账号资料。</p>}
 <p>博客HTTPS页面不会在后台连接局域网HTTP；请在新标签页直接打开地址。若浏览器询问本地网络权限，仅用于连接你选择的主机，昵称与游戏动作发给该主机，无第三方接收；房间最多2小时且重启丢失。你可拒绝，仍可用手动复制地址方式。</p><p>连不上时检查主机是否运行、是否同网、访客Wi-Fi/AP隔离和防火墙；不要禁用整个防火墙或配置公网映射。昵称保存7天，不同IP/端口的浏览器存储彼此独立。</p></section>;
}
