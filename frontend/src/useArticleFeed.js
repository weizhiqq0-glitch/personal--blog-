import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';

export function useArticleFeed({ listPage, token, setModuleError }) {
  const [articles, setArticles] = useState([]);
  const [stats, setStats] = useState({ articles: 0, comments: 0, users: 0 });
  const [loading, setLoading] = useState(true);
  const listRequest = useRef(0);
  const refresh = useCallback(async (signal) => {
    const requestId = ++listRequest.current;
    const active = () => !signal?.aborted && requestId === listRequest.current;
    await Promise.all([
      api('/articles', { signal })
        .then(list => { if (active()) { setArticles(list); setModuleError('articles', ''); } })
        .catch(e => { if (active()) { setArticles([]); setModuleError('articles', e.message); } })
        .finally(() => { if (active()) setLoading(false); }),
      api('/stats', { signal })
        .then(totals => { if (active()) { setStats(totals); setModuleError('stats', ''); } })
        .catch(e => { if (active()) setModuleError('stats', e.message); }),
    ]);
  }, [setModuleError]);
  useEffect(() => {
    if (!listPage) return;
    const controller = new AbortController();
    refresh(controller.signal);
    return () => controller.abort();
  }, [listPage, token, refresh]);
  return { articles, stats, loading, refresh };
}
