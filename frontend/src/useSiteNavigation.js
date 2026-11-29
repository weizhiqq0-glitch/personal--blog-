import { useCallback, useEffect, useState } from 'react';
import { routeFromHash } from './routing';

const currentRoute = () => routeFromHash(window.location.hash);

export function useSiteNavigation() {
  const [route, setRoute] = useState(currentRoute);
  const [introPhase, setIntroPhase] = useState(() => sessionStorage.getItem('mowu-swarm-seen') === 'yes' || currentRoute() !== '/' || localStorage.getItem('mowu-reduce-animation') === 'yes' || window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'done' : 'playing');
  useEffect(() => {
    const navigate = () => {
      const next = currentRoute(); setRoute(next); if (next !== '/') setIntroPhase('done');
      // Native in-page anchors already scroll to their target. Reset only page routes.
      if (next.startsWith('/')) window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);
  const finishIntro = useCallback(() => setIntroPhase('done'), [setIntroPhase]);
  const revealIntro = useCallback(() => setIntroPhase(current => current === 'playing' ? 'revealing' : current), [setIntroPhase]);
  useEffect(() => {
    sessionStorage.setItem('mowu-swarm-seen', 'yes');
    if (introPhase === 'done') return;
    const clock = { visibleMs: 0, previous: performance.now() };
    const reset = () => { clock.previous = performance.now(); };
    document.addEventListener('visibilitychange', reset);
    const fallback = setInterval(() => {
      const now = performance.now();
      if (!document.hidden) clock.visibleMs += now - clock.previous;
      clock.previous = now;
      if (clock.visibleMs >= 4000) finishIntro();
    }, 250);
    return () => { clearInterval(fallback); document.removeEventListener('visibilitychange', reset); };
  }, [finishIntro, introPhase]);
  return { route, introPhase, finishIntro, revealIntro };
}
