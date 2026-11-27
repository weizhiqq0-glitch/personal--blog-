import { useEffect, useState } from 'react';
const automaticDark = () => { const hour = new Date().getHours(); return hour < 6 || hour >= 18; };
export function useTheme() {
  const [theme, setTheme] = useState(() => { const saved = localStorage.getItem('blog-theme'); return ['auto', 'light', 'dark'].includes(saved) ? saved : 'auto'; });
  const [night, setNight] = useState(automaticDark);
  useEffect(() => {
    if (theme !== 'auto') return;
    const clock = { timer: undefined };
    const update = () => {
      clearTimeout(clock.timer);
      if (document.hidden) return;
      setNight(automaticDark());
      const next = new Date();
      if (next.getHours() < 6) next.setHours(6, 0, 0, 0);
      else if (next.getHours() < 18) next.setHours(18, 0, 0, 0);
      else { next.setDate(next.getDate() + 1); next.setHours(6, 0, 0, 0); }
      clock.timer = setTimeout(update, Math.max(1000, next.getTime() - Date.now()));
    };
    update();
    window.addEventListener('focus', update);
    document.addEventListener('visibilitychange', update);
    return () => { clearTimeout(clock.timer); window.removeEventListener('focus', update); document.removeEventListener('visibilitychange', update); };
  }, [theme]);
  function choose(value) { setTheme(value); localStorage.setItem('blog-theme', value); }
  return { theme, choose, dark: theme === 'auto' ? night : theme === 'dark' };
}
