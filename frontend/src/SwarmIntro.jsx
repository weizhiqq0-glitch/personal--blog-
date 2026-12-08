import { Component, useEffect, useRef, useState } from 'react';
import './SwarmIntro.css';
import { BlinkStar } from './BlinkStar';
import { StellarSky } from './StellarSky';
import {SunCycle} from './SunCycle';
import { SakuraEdges } from './SakuraEdges';

export class SwarmIntroBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onFailure(); }
  render() { return this.state.failed ? null : this.props.children; }
}

export function SwarmIntro({ onReveal, onDone }) {
  const root = useRef(null);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (motion.matches) { onDone(); return; }
    const clock = { frame: 0, elapsed: 0, previous: performance.now(), revealed: false, finished: false };
    const finish = () => { if (!clock.finished) { clock.finished = true; onDone(); } };
    const tick = now => {
      clock.elapsed += now - clock.previous; clock.previous = now;
      if (!clock.revealed && clock.elapsed >= 2040) {
        const target = document.querySelector('.cosmic-companion')?.getBoundingClientRect();
        const star = root.current?.querySelector('.cosmic-intro-star')?.getBoundingClientRect();
        if (target && star) {
          root.current.style.setProperty('--star-land-x', `${target.x + target.width / 2 - star.x - star.width / 2}px`);
          root.current.style.setProperty('--star-land-scale', target.width / star.width);
          root.current.style.setProperty('--star-land-y', `${target.y + target.height / 2 - star.y - star.height / 2}px`);
        }
        clock.revealed = true; setExiting(true); onReveal();
      }
      if (clock.elapsed >= 2620) finish();
      else clock.frame = requestAnimationFrame(tick);
    };
    const visibility = () => {
      cancelAnimationFrame(clock.frame);
      root.current?.classList.toggle('swarm-intro--paused', document.hidden);
      if (!document.hidden && !clock.finished) { clock.previous = performance.now(); clock.frame = requestAnimationFrame(tick); }
    };
    const reduce = () => { if (motion.matches) finish(); };
    const escape = event => { if (event.key === 'Escape') finish(); };
    visibility();
    document.addEventListener('visibilitychange', visibility);
    motion.addEventListener('change', reduce);
    window.addEventListener('keydown', escape);
    return () => {
      cancelAnimationFrame(clock.frame);
      document.removeEventListener('visibilitychange', visibility);
      motion.removeEventListener('change', reduce);
      window.removeEventListener('keydown', escape);
    };
  }, [onDone, onReveal]);

  return <div ref={root} className={'swarm-intro cosmic-intro' + (exiting ? ' swarm-intro--exit' : '')} role="dialog" aria-modal="true" aria-label="小站开场动画">
<div className="swarm-intro__top"><span className="swarm-intro__brand">✦ MOWU / 星间手记</span><button type="button" onClick={onDone}>跳过动画 ↗</button></div>
<div className="cosmic-intro-sky" aria-hidden="true"><StellarSky/><SakuraEdges/></div><div className="cosmic-intro-core" aria-hidden="true"><SunCycle compact showcase/><div className="cosmic-intro-star"><BlinkStar/></div></div>
<div className="swarm-intro__progress"><span /></div></div>;
}
