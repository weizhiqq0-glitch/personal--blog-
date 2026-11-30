import { useEffect, useRef, useState } from 'react';
// Wheel styles share this stylesheet with content pages and are needed globally.
import './ContentPages.css';
import './StarNavigation.css';
import { BlinkStar } from './BlinkStar';
const destinations = [['/', '首页'], ['/search', '搜索'], ['/github', 'GitHub'], ['/tools', '工具箱'], ['/projects', '项目'], ['/archive', '归档'], ['/photos', '照片墙'], ['/music', '音乐'], ['/moments', '说说'], ['/chatter', '碎碎念'], ['/friends', '友链'], ['/about', '关于'], ['/members', '站员'], ['/history','成长历程']];
function NavigationWheel({ route, onClose, onNavigate }) {
  const dialog = useRef(null);
  const timer = useRef(null);
  const [closing, setClosing] = useState(false);
  const close = path => {
    if (timer.current) return;
    setClosing(true);
    timer.current = setTimeout(() => {
      onClose();
      if (typeof path === 'string') { onNavigate?.(); window.location.hash = path; }
    }, window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180);
  };
  useEffect(() => { const element = dialog.current; element.showModal(); return () => { clearTimeout(timer.current); element.close(); }; }, []);
  return <dialog className={'wheel-dialog star-navigation' + (closing ? ' is-closing' : '')} ref={dialog} aria-label="小站星图导航" onCancel={e => { e.preventDefault(); close(); }} onClick={e => { if (e.target === e.currentTarget) close(); }}><h2 className="star-map-heading">小站星图</h2><div className="navigation-wheel"><svg className="star-map-lines" viewBox="0 0 600 600" aria-hidden="true"><ellipse cx="300" cy="300" rx="240" ry="225"/><ellipse cx="300" cy="300" rx="180" ry="168"/>{destinations.map(([path], index) => { const angle=index*Math.PI*2/destinations.length-Math.PI/2; return <path key={path} d={`M300 300L${300+Math.cos(angle)*230} ${300+Math.sin(angle)*230}`}/>; })}</svg><div className="wheel-center"><button autoFocus onClick={close} aria-label="关闭小站星图导航"><BlinkStar/><small>收起星图</small></button></div>{destinations.map(([path, label], index) => {
    const angle = index * Math.PI * 2 / destinations.length - Math.PI / 2;
    return <a href={'#' + path} key={path} onClick={event => {
      if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault(); close(path);
    }} aria-current={route === path ? 'page' : undefined} style={{ '--delay': index*10+'ms', left: 50 + Math.cos(angle) * 39 + '%', top: 50 + Math.sin(angle) * 39 + '%' }}><i aria-hidden="true">✦</i><span>{label}</span></a>;
  })}</div></dialog>;
}
export function RadialNav({ route, onNavigate }) {
  const [open, setOpen] = useState(false);
  const launcher = useRef(null), wasOpen = useRef(false);
  useEffect(() => { if (!open && wasOpen.current) launcher.current?.focus(); wasOpen.current = open; }, [open]);
  const restore = () => { setOpen(false); launcher.current?.focus(); };
  return <><button ref={launcher} className="wheel-launcher" onClick={() => setOpen(true)} aria-label="打开圆盘导航" aria-haspopup="dialog" aria-expanded={open}>⌘<span>导航</span></button>{open && <NavigationWheel route={route} onClose={restore} onNavigate={onNavigate} />}</>;
}
