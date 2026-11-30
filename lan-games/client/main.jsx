import React from '../../frontend/node_modules/react';
import {createRoot} from '../../frontend/node_modules/react-dom/client';
import {Undercover} from '../../frontend/src/Undercover';
import {Snake} from './Snake';
import './style.css';
import {RoomDirectory} from './RoomDirectory';
import {SceneProvider} from '../../frontend/src/SceneProvider';
import {useScene} from '../../frontend/src/scene-context';
function App(){
 const {dark,theme,choose}=useScene();const [page,setPage]=React.useState(()=>location.hash.slice(1).split('?')[0]);
 React.useEffect(()=>{const change=()=>setPage(location.hash.slice(1).split('?')[0]);window.addEventListener('hashchange',change);return()=>window.removeEventListener('hashchange',change);},[]);
 return <main className={dark?'lan-dark':'lan-light'}><header className="lan-header"><a href="#">MOWU · 局域网游戏</a><span>仅本机 / 同网设备 · 无需登录</span><select aria-label="大厅主题" value={theme} onChange={e=>choose(e.target.value)}><option value="auto">自动北京时间</option><option value="light">日间</option><option value="dark">夜间</option></select></header>
 {page==='undercover'?<Undercover lan/>:page==='snake'?<Snake/>:<section><p className="eyebrow">PLAY TOGETHER</p><h1>朋友在身边，游戏在这里</h1><p>所有页面和规则由这台主机提供。无需外网或博客账号。</p><div className="game-cards"><article><h2>谁是卧底</h2><p>4—10人，先填写昵称，再创建或加入房间。</p><a href="#undercover">开始游戏 →</a></article><article><h2>同桌贪吃蛇</h2><p>MOWU自研 · 2—8人。吃食物、避开蛇身，坚持到最后。</p><a href="#snake">打开贪吃蛇 →</a></article></div><RoomDirectory/><p>其他设备直接打开主机启动窗口显示的局域网地址，不要输入localhost。主机关闭后房间消失。</p><p>如连不上：确认同一Wi-Fi、主机未停止；访客网络/AP隔离或防火墙可能禁止互访。不要关闭整个防火墙，也不要开放公网。</p></section>}
 <footer><a href="/LICENSES.txt" target="_blank" rel="noopener noreferrer">版权和依赖声明</a><p>HTTP局域网通信不加密，仅供信任的同网朋友使用，不输入密码或敏感资料。</p></footer></main>;
}createRoot(document.getElementById('root')).render(<SceneProvider><App/></SceneProvider>);
