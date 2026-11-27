import { useEffect, useRef, useState } from 'react';

export function Wallpaper({ wallpaper }) {
  const video = useRef(null);
  const [failedSource, setFailedSource] = useState('');
  const [motion, setMotion] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setMotion(!query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  const { source, value } = wallpaper;
  useEffect(() => {
    const update = () => {
      if (!video.current) return;
      if (document.hidden || !motion) video.current.pause();
      else video.current.play().catch(() => {});
    };
    update(); document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, [source, motion]);
  if (!source || failedSource === source) return null;
  return <div className="personal-wallpaper" aria-hidden="true">
    {value?.kind === 'video' ? <video key={source} ref={video} src={source} muted loop playsInline autoPlay={motion} preload="metadata" onError={() => setFailedSource(source)} /> : <img decoding="async" src={source} alt="" onError={() => setFailedSource(source)} />}
    <div className="wallpaper-shade" />
  </div>;
}
