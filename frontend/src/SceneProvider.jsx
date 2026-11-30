import {useEffect,useRef,useState} from 'react';
import {sceneAt,nextSceneDelay} from '../../shared/scene-state.mjs';
import {SceneContext} from './scene-context';
export function SceneProvider({children}){
 const pointerPosition=useRef(null);
 const [quality,setQuality]=useState(()=>localStorage.getItem('mowu-scene-quality')||'auto');
 const [mode,setMode]=useState(()=>{const m=localStorage.getItem('blog-theme');return ['auto','light','dark'].includes(m)?m:'auto';});
 const [scene,setScene]=useState(()=>sceneAt(Date.now(),mode));
 const [motion,setMotion]=useState(()=>matchMedia('(prefers-reduced-motion: reduce)').matches);
 const [visible,setVisible]=useState(()=>!document.hidden),[effects,setEffects]=useState(()=>localStorage.getItem('mowu-reduce-animation')!=='yes');
 useEffect(()=>{let timer;const media=matchMedia('(prefers-reduced-motion: reduce)');const update=()=>{clearTimeout(timer);setVisible(!document.hidden);setMotion(media.matches);const now=Date.now();setScene(sceneAt(now,mode));if(!document.hidden){const delay=nextSceneDelay(now,mode);if(delay!==null)timer=setTimeout(update,delay);}};
  update();document.addEventListener('visibilitychange',update);window.addEventListener('focus',update);media.addEventListener('change',update);return()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',update);window.removeEventListener('focus',update);media.removeEventListener('change',update);};},[mode]);
 function choose(value){if(!['auto','light','dark'].includes(value))return;localStorage.setItem('blog-theme',value);setMode(value);setScene(sceneAt(Date.now(),value));}
 function chooseEffects(value){localStorage.setItem('mowu-reduce-animation',value?'no':'yes');setEffects(value);}
 function chooseQuality(value){if(!['auto','full','low'].includes(value))return;localStorage.setItem('mowu-scene-quality',value);setQuality(value);}
 const low=quality==='low'||quality==='auto'&&((navigator.hardwareConcurrency||8)<=4||(navigator.deviceMemory||8)<=4);
 return <SceneContext.Provider value={{...scene,theme:mode,choose,reduce:motion||!effects,visible,effects,chooseEffects,pointerPosition,quality,chooseQuality,low}}>{children}</SceneContext.Provider>;
}
