import {useEffect,useRef,useState} from 'react';
import {useScene} from './scene-context';import {DogArt} from './SunCycle';import {useWeather} from './weather-session';
export function Pet({hidden,deferred=false}){
 const scene=useScene(),weather=useWeather(),[enabled,setEnabled]=useState(()=>localStorage.getItem('mowu-pet')==='on'),[started,setStarted]=useState(false),[text,setText]=useState(''),[awake,setAwake]=useState(false),[actions,setActions]=useState(false);const timeout=useRef(null);
 useEffect(()=>{if(!enabled||hidden||deferred||!scene.visible)return;const id=setTimeout(()=>setStarted(true),300);return()=>clearTimeout(id);},[enabled,hidden,deferred,scene.visible]);
 useEffect(()=>{if(!enabled||hidden||deferred||!scene.visible||scene.dark||scene.reduce)return;const id=setInterval(()=>{setText('太阳慢慢走，小站陪你把今天写完。');clearTimeout(timeout.current);timeout.current=setTimeout(()=>setText(''),5000);},300000);return()=>clearInterval(id);},[enabled,hidden,deferred,scene.visible,scene.dark,scene.reduce]);
 useEffect(()=>()=>clearTimeout(timeout.current),[]);
 function respond(message){setAwake(true);setText(message);clearTimeout(timeout.current);timeout.current=setTimeout(()=>{setText('');setAwake(false);},4500);}
 function toggle(){setEnabled(v=>{localStorage.setItem('mowu-pet',v?'off':'on');return !v;});setStarted(false);setActions(false);setText('');setAwake(false);clearTimeout(timeout.current);}
 if(hidden||deferred)return null;
 return <aside className="scene-dog-companion" aria-label="哮天犬伙伴">{enabled&&started&&scene.visible&&<>{text&&<p role="status" className="dog-response">{text}</p>}<button className="dog-main-button" aria-label={scene.dark?'轻唤沉睡的哮天犬':'与哮天犬互动'} onClick={()=>respond(scene.dark?'我在守着星空，等太阳种子醒来。':weather?weather.description+' · '+weather.temperature+'°C，天气是你刚刚授权查询的。':'今天天气还没有查询，我们先聊聊这篇文章。')}><DogArt white={scene.dark} sleeping={scene.dark&&!awake}/></button>{actions&&<div className="dog-actions"><button onClick={()=>respond('收到你的摸摸，耳朵轻轻动一下。')}>摸摸头</button><button onClick={()=>respond('谢谢投喂，尾巴摇一摇。')}>投喂</button><button onClick={()=>respond('我陪你看一会儿太阳。')}>逗犬</button><button onClick={()=>respond('今日心情：适合把灵感写下来。')}>今日心情</button><a href="#/search">站内搜索</a><button onClick={()=>{setAwake(false);setText('');setActions(false);}}>继续休息</button></div>}</>}
 <div className="dog-controls"><button aria-pressed={enabled} onClick={toggle}>{enabled?'收起伙伴':'唤醒哮天犬'}</button>{enabled&&<button aria-expanded={actions} onClick={()=>setActions(v=>!v)}>互动</button>}</div></aside>;
}
