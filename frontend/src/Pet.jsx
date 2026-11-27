import { useEffect, useRef, useState } from 'react';
function PetFrame({ frame, dark, onLoad }) {
  // Capture the current theme on each wake/remount, then keep the URL stable.
  const [initialTheme] = useState(dark ? 'dark' : 'light');
  return <iframe ref={frame} title="Live2D看板猫" src={'./pet.html?theme=' + initialTheme} onLoad={onLoad} className="pet-frame" sandbox="allow-scripts allow-same-origin" referrerPolicy="no-referrer" />;
}
export function Pet({ hidden, deferred = false, dark = false }) {
  const [enabled, setEnabled] = useState(() => { const saved = localStorage.getItem('mowu-pet'); return saved === null ? matchMedia('(min-width: 901px) and (prefers-reduced-motion: no-preference)').matches : saved === 'on'; });
  const [status, setStatus] = useState('loading');
  const [started, setStarted] = useState(false);
  const frame = useRef(null);
  const latestDark = useRef(dark);
  const sendTheme = () => frame.current?.contentWindow?.postMessage({ petTheme: latestDark.current ? 'dark' : 'light' }, location.origin);
  useEffect(() => { latestDark.current = dark; sendTheme(); }, [dark, hidden, deferred, enabled, started]);
  useEffect(() => {
    if (!enabled || hidden || deferred || started) return;
    // Do not compete with the opening animation, parsing and first API responses.
    const begin = () => { if (!document.hidden) setStarted(true); };
    const idle = window.requestIdleCallback?.(begin, { timeout: 1500 });
    const timer = idle === undefined ? setTimeout(begin, 300) : undefined;
    document.addEventListener('visibilitychange', begin);
    return () => { if (idle !== undefined) window.cancelIdleCallback(idle); clearTimeout(timer); document.removeEventListener('visibilitychange', begin); };
  }, [enabled, hidden, deferred, started]);
  useEffect(() => {
    function receive(event) {
      if (event.origin !== location.origin || event.source !== frame.current?.contentWindow) return;
      if (event.data?.petAction === 'search') window.location.hash = '/search';
      if (['loading', 'ready', 'error'].includes(event.data?.petStatus)) setStatus(event.data.petStatus);
      if (event.data?.petStatus === 'listening') sendTheme();
    }
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, []);
  function toggle() { const next = !enabled; setEnabled(next); setStarted(next); setStatus('loading'); localStorage.setItem('mowu-pet', next ? 'on' : 'off'); }
  return <aside className={'pet-companion' + (hidden ? ' pet-hidden' : '')} aria-label="小站看板猫">
    {enabled && started && !hidden && !deferred && <><PetFrame frame={frame} dark={dark} onLoad={sendTheme} />{status === 'error' && <p className="pet-error" role="status">看板猫暂时没赶到，请收起后重新唤醒。</p>}</>}
    <button className="pet-toggle" onClick={toggle} aria-pressed={enabled}>{enabled ? '收起看板猫 ×' : '唤醒看板猫 ✦'}</button>
  </aside>;
}
