import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { BlinkStar } from './BlinkStar';
import { StellarSky } from './StellarSky';
export function HomeHero({ stats, onBrowse }) {
const scene = useRef(null);
const sceneVisible = useRef(true);
const sceneTimer = useRef(null);
const [sceneIndex, setSceneIndex] = useState(0);
useEffect(() => {
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const update = () => {
    clearTimeout(sceneTimer.current);
    if (scene.current) scene.current.dataset.visible = String(sceneVisible.current);
    if (document.hidden || !sceneVisible.current || motion.matches) return;
    sceneTimer.current = setTimeout(() => { setSceneIndex(index => (index + 1) % 3); update(); }, 18000);
  };
  const observer = new IntersectionObserver(([entry]) => { sceneVisible.current = entry.isIntersecting; update(); });
  observer.observe(scene.current);
  document.addEventListener('visibilitychange', update); motion.addEventListener('change', update); update();
  return () => { observer.disconnect(); clearTimeout(sceneTimer.current); document.removeEventListener('visibilitychange', update); motion.removeEventListener('change', update); };
}, []);
return <><section className="hero-card journal-hero" aria-labelledby="journal-title">
<div className="hero-copy"><p className="eyebrow">MOWU / 星间手记 · PERSONAL JOURNAL</p><h1 id="journal-title">在平凡日子里，<br/>收集一点<span className="heading-accent">星光。</span></h1><div className="hero-note"><span className="hero-note-line" aria-hidden="true"/><p className="intro">生活、热爱与创造，都有自己的轨道。<br/>这里存放我的文字，也欢迎你的到来。</p></div><a className="primary-button" href="#articles" onClick={onBrowse}>开始阅读 <Icon name="arrow" size={18}/></a><span className="hero-footnote">记录此刻，也望向更远的地方。</span></div>
<figure ref={scene} className="cosmic-hero-scene" aria-label="星空中的带环行星与眨眼星星"><StellarSky/><div className="cosmic-orbit"/><div className="cosmic-planet"/><div className="cosmic-secondary" aria-hidden="true"><i key={sceneIndex} className={["celestial-sun","celestial-neutron","celestial-hole"][sceneIndex]}/></div><div className="cosmic-companion"><BlinkStar/></div></figure>
</section><section className="stats-row journal-colophon" aria-label="小站统计"><span className="colophon-heading">星光有迹</span><div><strong>{stats.articles}</strong><span>篇记录</span></div><div><strong>{stats.comments}</strong><span>次交流</span></div><div><strong>{stats.users}</strong><span>位站员</span></div><a href="#/about">认识这个小站 ↗</a></section></>;
}
