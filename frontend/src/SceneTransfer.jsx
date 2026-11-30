import {useLayoutEffect,useState} from 'react';
import {useScene} from './scene-context';
import {BlinkStar} from './BlinkStar';
const center=r=>({x:r.left+r.width/2,y:r.top+r.height/2});
const mix=(a,b,p)=>({x:a.x+(b.x-a.x)*p,y:a.y+(b.y-a.y)*p});
export function SceneTransfer(){
 const scene=useScene(),[anchors,setAnchors]=useState(null);
 const active=scene.phase==='sunrise'&&scene.visible&&!scene.reduce&&!scene.low;
 useLayoutEffect(()=>{
  if(!active)return;
  const measure=()=>{
   const visible=selector=>[...document.querySelectorAll(selector)].map(n=>n.getBoundingClientRect()).find(r=>r.width&&r.top>=0&&r.bottom<=innerHeight);
   const source=visible('.brand-mark .blink-star,.wheel-center .blink-star'),sun=visible('.hero-card .cycle-sun,.scene-reading-anchor .cycle-sun');
   const point=scene.pointerPosition.current;
   setAnchors({from:source?center(source):{x:innerWidth*.45,y:100},seed:point&&point.x>0&&point.y>0?point:{x:innerWidth*.65,y:innerHeight*.4},to:sun?center(sun):{x:innerWidth*.85,y:innerHeight*.3}});
  };
  measure();window.addEventListener('resize',measure);return()=>window.removeEventListener('resize',measure);
 },[active,scene.pointerPosition]);
 if(!active||!anchors)return null;
 const p=scene.transition,position=p<.5?mix(anchors.from,anchors.seed,p*2):mix(anchors.seed,anchors.to,(p-.5)*2);
 return <div className="scene-transfer" aria-hidden="true" data-step={p<.5?'star-to-seed':'seed-to-sun'} style={{left:position.x,top:position.y,opacity:p>.85?(1-p)/.15:1}}><span className="transfer-star" style={{opacity:p<.5?1:Math.max(0,1-(p-.5)*5)}}><BlinkStar/></span><span className="transfer-sun" style={{opacity:Math.min(1,Math.max(0,(p-.35)*5))}}/></div>;
}
