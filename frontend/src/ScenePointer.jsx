import {useEffect,useRef} from 'react';import {useScene} from './scene-context';
export function ScenePointer({active}){
 const scene=useScene(),pointer=useRef(null),layer=useRef(null),state=useRef(scene);useEffect(()=>{state.current=scene;});
 useEffect(()=>{if(!scene.dark||scene.reduce||scene.low||!scene.visible){if(pointer.current)pointer.current.style.opacity='0';layer.current?.replaceChildren();}},[scene.dark,scene.reduce,scene.low,scene.visible]);
 useEffect(()=>{
  const fine=matchMedia('(pointer:fine) and (hover:hover)'),node=pointer.current;const fx=layer.current,clock={last:0,cooldown:-Infinity,inside:false,revealTimer:null,moveTimer:null,pending:null};
  const allowed=()=>active&&fine.matches&&!state.current.reduce&&!state.current.low&&state.current.visible&&!document.hidden&&!location.hash.includes('/experience');
  const hide=()=>{node.style.opacity='0';node.classList.remove('is-extinguished');clock.inside=false;clearTimeout(clock.revealTimer);clearTimeout(clock.moveTimer);clock.moveTimer=null;clock.pending=null;};
  const move=e=>{if(!allowed()||e.pointerType!=='mouse'||e.buttons){hide();return;}const now=performance.now();if(now-clock.last<24){clock.pending=e;if(!clock.moveTimer)clock.moveTimer=setTimeout(()=>{clock.moveTimer=null;const latest=clock.pending;clock.pending=null;if(latest)move(latest);},Math.max(1,24-(now-clock.last)));return;}clock.last=now;
   state.current.pointerPosition.current={x:e.clientX,y:e.clientY};
   if(!state.current.dark||state.current.phase==='sunset'&&state.current.transition<.5||e.target.closest?.('input,textarea,select,a,button,.article-body')){hide();return;}
   const size=8+8*state.current.pNight;node.style.width=node.style.height=size+'px';node.style.transform=`translate(${e.clientX+13}px,${e.clientY+13}px)`;node.style.opacity='.85';
   const hole=document.querySelector('.viewport-cycle .cycle-hole'),r=hole?.getBoundingClientRect();if(r&&r.width){const distance=Math.hypot(e.clientX-(r.left+r.width/2),e.clientY-(r.top+r.height/2));const inCenter=distance<32;
    const strength=Math.max(0,1-distance/140),angle=Math.atan2(r.top+r.height/2-e.clientY,r.left+r.width/2-e.clientX);
    node.style.borderRadius='50%';node.style.transform+=` rotate(${angle}rad) scale(${1+strength*.45},${1-strength*.2})`;
    if(inCenter&&!clock.inside&&now-clock.cooldown>5000){clock.cooldown=now;node.classList.remove('is-extinguished');void node.offsetWidth;node.classList.add('is-extinguished');clock.revealTimer=setTimeout(()=>node.classList.remove('is-extinguished'),1000);}clock.inside=inCenter;
   }
  };
  const click=e=>{if(!allowed()||!e.target.closest?.('button,a,[role=button]'))return;const root=layer.current;if(root.childElementCount>=5)root.firstElementChild.remove();const dot=document.createElement('i');dot.className='scene-feedback';dot.style.left=e.clientX-11+'px';dot.style.top=e.clientY-11+'px';dot.addEventListener('animationend',()=>dot.remove(),{once:true});root.append(dot);};
  const leave=e=>{if(!e.relatedTarget)hide();};window.addEventListener('pointermove',move,{passive:true});window.addEventListener('pointerout',leave,{passive:true});window.addEventListener('click',click,{passive:true});document.addEventListener('visibilitychange',hide);fine.addEventListener('change',hide);
  return()=>{hide();fx?.replaceChildren();window.removeEventListener('pointermove',move);window.removeEventListener('pointerout',leave);window.removeEventListener('click',click);document.removeEventListener('visibilitychange',hide);fine.removeEventListener('change',hide);};
 },[active]);
 return <><div ref={pointer} className="scene-solar-pointer" aria-hidden="true"/><div ref={layer} aria-hidden="true"/></>;
}
