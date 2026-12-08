import {SunCycle} from './SunCycle';
import {useEffect,useRef} from 'react';
import './JournalAmbience.css';
import { SakuraEdges } from './SakuraEdges';
import { StellarSky } from './StellarSky';
import {useScene} from './scene-context';

// Fixed, sparse choreography: no particle engine, per-frame JS or random layout.
const petals=[
  {position:'28%',duration:'27s',delay:'-6s',sway:'7.3s'},
  {position:'68%',duration:'34s',delay:'-23s',sway:'9.1s'},
  {position:'44%',duration:'31s',delay:'-13s',sway:'8.4s'},
];
export function JournalAmbience({dark,active}){
  const scene=useScene();
  const nightOpacity=scene.reduce?Number(dark):scene.phase==='sunset'?Math.min(1,Math.max(0,(scene.transition-.25)*2)):scene.phase==='sunrise'?1-scene.transition:Number(dark);
  const layer=useRef(null);
  useEffect(()=>{
    const element=layer.current;
    const visibility=()=>{element.dataset.paused=String(document.hidden);};
    visibility();document.addEventListener('visibilitychange',visibility);
    return ()=>document.removeEventListener('visibilitychange',visibility);
  },[]);
  return <div ref={layer} className="journal-ambience" aria-hidden="true" data-night={dark} data-active={active} data-static={scene.reduce||scene.low}>
    <div className="ambience-mode ambience-day" style={{opacity:active?1-nightOpacity:0}}><SakuraEdges/>
      {['left','right'].map(side=><div key={side} className={'ambience-rail ambience-'+side}>
        {petals.map((petal,index)=><span key={index} className="ambience-fall" style={{left:petal.position,'--fall-duration':petal.duration,'--fall-delay':side==='left'?petal.delay:['-18s','-4s','-27s'][index],'--sway-duration':petal.sway}}><span className="ambience-petal" /></span>)}
      </div>)}
    </div>
    <div className="ambience-mode ambience-night" style={{opacity:active?nightOpacity:0}}><SunCycle backdrop compact/><div className="galactic-haze"/><StellarSky/>
      <div className="ambience-rail ambience-left"><span className="ambience-streak" /></div>
      <div className="ambience-rail ambience-right"><span className="ambience-streak" /></div>
    </div>
  </div>;
}
