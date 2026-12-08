import {useEffect,useId,useMemo,useState} from 'react';
import {sketchTrees} from './scene-art/sakura-sketch';
import {sakuraDefs} from './scene-art/art';
export function SakuraEdges(){
 const id=useId().replaceAll(':',''),[size,setSize]=useState(()=>({vw:innerWidth,H:innerHeight}));
 useEffect(()=>{let frame=0;const resize=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>setSize({vw:innerWidth,H:innerHeight}));};window.addEventListener('resize',resize);return()=>{cancelAnimationFrame(frame);window.removeEventListener('resize',resize);};},[]);
 const markup=useMemo(()=>{const mobile=size.vw<=760;let svg=sketchTrees({...size,mobile});svg=svg.replace('<defs>','<defs>'+sakuraDefs());return svg.replaceAll('sk-flower','sk-flower-'+id).replaceAll('sk-p"','sk-p-'+id+'"').replaceAll('#sk-p"','#sk-p-'+id+'"').replaceAll('sketch-bark-left','sketch-bark-left-'+id).replaceAll('sketch-bark-right','sketch-bark-right-'+id);},[size,id]);
 return <div className="sakura-edges sketch-edges" aria-hidden="true" dangerouslySetInnerHTML={{__html:markup}}/>;
}
