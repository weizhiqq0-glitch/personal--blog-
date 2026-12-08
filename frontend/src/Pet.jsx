import {useEffect,useRef,useState} from 'react';
import {useScene} from './scene-context';
import {useWeather} from './weather-session';
import {createDog} from './scene-art/dog-runtime';
import './scene-art/dog.css';
export function Pet({hidden,deferred=false}){
 const scene=useScene(),weather=useWeather(),[actions,setActions]=useState(false),[enabled,setEnabled]=useState(()=>localStorage.getItem('mowu-pet')==='on');
 const [narrow,setNarrow]=useState(()=>matchMedia('(max-width:1663px)').matches),[expanded,setExpanded]=useState(false),launcher=useRef(null),close=useRef(null);
 const root=useRef(null),controller=useRef(null),[text,setText]=useState(''),timeout=useRef(null);
 const active=enabled&&(!narrow||expanded)&&!hidden&&!deferred&&scene.visible;
 useEffect(()=>{const media=matchMedia('(max-width:1663px)'),change=()=>{setNarrow(media.matches);setExpanded(false);setActions(false);};media.addEventListener('change',change);return()=>media.removeEventListener('change',change);},[]);
 useEffect(()=>{if(narrow&&expanded)close.current?.focus();},[narrow,expanded]);
 useEffect(()=>{if(!active||!root.current)return;const dog=createDog(root.current,{night:scene.dark,reduce:scene.reduce||scene.low,onGreet:()=>{setActions(true);}});controller.current=dog;return()=>{dog.destroy();controller.current=null;};},[active,scene.dark,scene.reduce,scene.low]);
 useEffect(()=>{if(!active){clearTimeout(timeout.current);}return()=>clearTimeout(timeout.current);},[active]);
 function respond(){setText(weather?weather.description+' · '+weather.temperature+'°C（已授权天气）':'');clearTimeout(timeout.current);timeout.current=setTimeout(()=>setText(''),4500);if(scene.dark)controller.current?.wakeUp();}
 function toggle(){setEnabled(v=>{localStorage.setItem('mowu-pet',v?'off':'on');return !v;});setText('');}
 function dismiss(){setExpanded(false);setActions(false);setText('');queueMicrotask(()=>launcher.current?.focus());}
 if(hidden||deferred)return null;
 return <aside className={'scene-dog-companion'+(scene.dark?' night':'')} data-actions={actions} data-narrow={narrow} data-expanded={expanded} aria-label="哮天犬伙伴" onKeyDown={e=>{if(narrow&&expanded&&e.key==='Escape'){e.stopPropagation();dismiss();}}}>
 {narrow&&<button ref={launcher} className="pet-launcher" aria-label="展开哮天犬伙伴" aria-expanded={expanded} aria-controls="companion-panel" onClick={()=>setExpanded(true)}>伙伴</button>}
 {(!narrow||expanded)&&<div id="companion-panel" className="companion-panel">{narrow&&<div className="pet-panel-heading"><span>哮天犬伙伴</span><button ref={close} aria-label="关闭伙伴面板" onClick={dismiss}>关闭</button></div>}{active&&<>{text&&<p role="status" className="dog-response">{text}</p>}<div ref={root} className="integrated-dog"/></>}<div className="dog-controls"><button aria-pressed={enabled} onClick={toggle}>{enabled?'收起伙伴':'唤醒哮天犬'}</button>{enabled&&<button aria-expanded={actions} onClick={()=>{setActions(v=>!v);respond();}}>互动</button>}</div></div>}</aside>;
}

