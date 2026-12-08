import {dog,sleepDog,blackHole} from './scene-art/art';
import {useId,useRef,useEffect,useState,useMemo} from 'react';import {useScene} from './scene-context';import {BlinkStar} from './BlinkStar';
export function DogArt({white=false,sleeping=false,sky=false}){
 const markup=useMemo(()=>sleeping?sleepDog({}):dog(sky?'bite':'idle',{kind:white?'white':sky?'sky':'black',ground:!sky}),[white,sleeping,sky]);
 return <div className={'xiaotian-art'+(sky?' dog-facing-sun':'')} role={sky?undefined:'img'} aria-label={sky?undefined:white?'白色哮天犬':'黑色哮天犬'} aria-hidden={sky||undefined} dangerouslySetInnerHTML={{__html:markup}}/>;
}
export function SunCycle({compact=false,backdrop=false,showcase=false}){
 const scene=useScene(),uid=useId().replaceAll(':',''),night=scene.dark,sunset=scene.phase==='sunset',sunrise=scene.phase==='sunrise';
 const holeMarkup=useMemo(()=>blackHole()+'<path class="accretion-meteor" d="M15 42 Q450 85 354 204 Q325 266 255 195" fill="none" stroke="#bfccdd" stroke-width="1.5" stroke-dasharray="12 550"/><path class="accretion-meteor delayed" d="M480 360 Q25 320 158 170 Q212 115 255 195" fill="none" stroke="#e3cbac" stroke-width="1" stroke-dasharray="9 520"/>',[]);
 const root=useRef(null),[inView,setInView]=useState(true);
 useEffect(()=>{const observer=new IntersectionObserver(([entry])=>setInView(entry.isIntersecting));observer.observe(root.current);return()=>observer.disconnect();},[]);
 const clamp=x=>Math.max(0,Math.min(1,x)),p=scene.transition,instant=scene.reduce;
 const sunOpacity=instant?Number(!night):sunset?1-clamp(p/.375):sunrise?clamp((p-.7)/.3):Number(!night);
 const holeOpacity=instant?Number(night):sunset?clamp(p/.5):sunrise?1-clamp(p/.5):Number(night);
 return <div ref={root} className={'sun-cycle'+(compact?' compact':'')+(backdrop?' viewport-cycle':'')} data-showcase={showcase} data-phase={scene.phase} data-paused={!inView||!scene.visible||scene.reduce||scene.low} style={{'--day-p':scene.pDay,'--night-p':scene.pNight,'--transfer-p':scene.transition}}>
 <svg viewBox="0 0 510 390" className="cycle-sky" aria-hidden="true"><defs><radialGradient id={'sun-'+uid}><stop stopColor="#ffefae"/><stop offset=".6" stopColor="#edbe67"/><stop offset="1" stopColor="#c87740"/></radialGradient><mask id={'eat-'+uid}><rect width="500" height="420" fill="white"/><circle cx={480-scene.pDay*225} cy="195" r="104" fill="black"/></mask></defs>
 <g className="cycle-sun" opacity={backdrop?0:sunOpacity}><circle cx="255" cy="195" r="120" fill="#ddab4c" opacity=".08"/><circle cx="255" cy="195" r="104" fill={'url(#sun-'+uid+')'} mask={'url(#eat-'+uid+')'}/><circle cx="255" cy="195" r="104" fill="none" stroke="#f0c37b" opacity=".3"/></g>
 <g className="cycle-hole" opacity={backdrop||showcase?holeOpacity:0} dangerouslySetInnerHTML={{__html:holeMarkup}}/></svg>
 <div className="cycle-dog" style={{left:(62-scene.pDay*10)+'%',display:backdrop?'none':undefined,transform:sunset?'rotate(-15deg) scale('+(1-clamp(p/.375))+')':undefined,opacity:sunOpacity}}><DogArt sky/></div>
 {!backdrop&&<div className="cycle-seed" aria-hidden="true" style={{opacity:!matchMedia('(pointer:fine)').matches&&night&&(!sunset||p>.5)?.55:0}}><BlinkStar/></div>}
 {!compact&&!backdrop&&<p className="cycle-progress">{scene.fixed?(night?'夜间场景 · 太阳种子积蓄中':'日间场景 · 固定场景'):night?`太阳种子积蓄 ${Math.floor(scene.pNight*100)}%`:`今日吞日 ${Math.floor(scene.pDay*100)}%`}<progress aria-label={night?'夜间太阳种子进度':'日间吞日进度'} value={night?scene.pNight:scene.pDay} max="1"/></p>}
 </div>;
}
