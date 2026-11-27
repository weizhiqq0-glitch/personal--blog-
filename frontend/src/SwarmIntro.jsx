import { Component, useEffect, useRef, useState } from 'react';
import './SwarmIntro.css';

const cursors = [
  { name: '布局', color: '#74dfc5', x: '16%', y: '12%', fromX: '-60vw', fromY: '-35vh', midX: '-3vw', midY: '4vh', delay: '0ms' },
  { name: '标题', color: '#ff8f92', x: '20%', y: '34%', fromX: '50vw', fromY: '-46vh', midX: '5vw', midY: '-4vh', delay: '130ms' },
  { name: '画面', color: '#f5cc73', x: '76%', y: '37%', fromX: '52vw', fromY: '38vh', midX: '-3vw', midY: '5vh', delay: '240ms' },
  { name: '数据', color: '#8bb9ff', x: '44%', y: '76%', fromX: '-44vw', fromY: '40vh', midX: '5vw', midY: '-4vh', delay: '340ms' },
  { name: '内容', color: '#d5a4f4', x: '20%', y: '87%', fromX: '-42vw', fromY: '24vh', midX: '3vw', midY: '-3vh', delay: '450ms' },
  { name: '内容', color: '#ffad72', x: '75%', y: '87%', fromX: '48vw', fromY: '-35vh', midX: '-4vw', midY: '3vh', delay: '550ms' },
];

export class SwarmIntroBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onFailure(); }
  render() { return this.state.failed ? null : this.props.children; }
}

export function SwarmIntro({ stats, firstArticle, onReveal, onDone }) {
  const root = useRef(null);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (motion.matches) { onDone(); return; }
    const clock = { frame: 0, elapsed: 0, previous: performance.now(), revealed: false, finished: false };
    const finish = () => { if (!clock.finished) { clock.finished = true; onDone(); } };
    const tick = now => {
      clock.elapsed += now - clock.previous; clock.previous = now;
      if (!clock.revealed && clock.elapsed >= 2040) { clock.revealed = true; setExiting(true); onReveal(); }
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

  return <div ref={root} className={'swarm-intro' + (exiting ? ' swarm-intro--exit' : '')} role="dialog" aria-modal="true" aria-label="小站开场动画">
    <div className="swarm-intro__top"><span className="swarm-intro__brand">✦ mowu的小站</span><button type="button" onClick={onDone}>跳过动画 ↗</button></div>
    <div className="swarm-intro__scene" aria-hidden="true">
      <svg className="swarm-intro__guides" viewBox="0 0 1000 600" preserveAspectRatio="none">
        <path d="M160 74H760V226M196 204V458H744M486 458H764" />
        <circle cx="160" cy="74" r="4" /><circle cx="760" cy="226" r="4" /><circle cx="486" cy="458" r="4" />
      </svg>
      <div className="swarm-intro__box swarm-intro__nav"><strong>✦ mowu的小站</strong><span>首页</span><span>文章</span><span>站员</span><i /><i /><i /></div>
      <div className="swarm-intro__box swarm-intro__hero"><small>一隅小站 · 一点日常</small><h1>淡淡的，<br />就会顺顺的。</h1><p>把生活的细碎，写成自己的故事。</p><b>翻开我的日常 ↗</b></div>
      <div className="swarm-intro__box swarm-intro__media"><div className="swarm-intro__sun" /><div className="swarm-intro__hill swarm-intro__hill--back" /><div className="swarm-intro__hill swarm-intro__hill--front" /><small>此刻，刚刚好</small></div>
      <div className="swarm-intro__box swarm-intro__stats"><span>文章 <strong>{stats.articles}</strong></span><span>评论 <strong>{stats.comments}</strong></span><span>成员 <strong>{stats.users}</strong></span></div>
      <div className="swarm-intro__box swarm-intro__card swarm-intro__card--first"><small>最新记录</small><strong>最近写了什么</strong><i /></div>
      <div className="swarm-intro__box swarm-intro__card swarm-intro__card--second"><small>一篇日常</small><strong>{firstArticle?.title || '把日子记下来'}</strong><i /></div>
      {cursors.map((cursor, index) => <div key={index} className={'swarm-intro__cursor swarm-intro__cursor--' + (index + 1)} style={{ '--cursor-color': cursor.color, '--cursor-x': cursor.x, '--cursor-y': cursor.y, '--from-x': cursor.fromX, '--from-y': cursor.fromY, '--mid-x': cursor.midX, '--mid-y': cursor.midY, '--cursor-delay': cursor.delay }}>
        <svg viewBox="0 0 26 32"><path d="M2 2 22 19 13 20 9 29Z" /></svg><span>{cursor.name}</span>
      </div>)}
    </div>
    <div className="swarm-intro__progress"><span /></div>
  </div>;
}
