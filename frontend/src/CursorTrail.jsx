import {useEffect,useRef} from 'react';
import {createCursorTrail} from './cursor-trail';
import './CursorTrail.css';

export function CursorTrail({dark,active}){
  const canvas=useRef(null),controller=useRef(null);
  useEffect(()=>{
    const trail=createCursorTrail(canvas.current);
    controller.current=trail;
    return ()=>{trail.destroy();controller.current=null;};
  },[]);
  useEffect(()=>{controller.current?.setDark(dark);},[dark]);
  useEffect(()=>{controller.current?.setActive(active);},[active]);
  return <canvas ref={canvas} className="cursor-trail" aria-hidden="true" />;
}
