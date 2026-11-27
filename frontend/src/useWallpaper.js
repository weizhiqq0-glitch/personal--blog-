import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
const origin = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
export function useWallpaper() {
  const [value, setValue] = useState(null);
  const [read, setRead] = useState({ known: false, loading: true, error: '', saving: false });
  const state = useRef(read), lifecycle = useRef(null), reading = useRef(null), writing = useRef(null), revision = useRef(0);
  const updateRead = useCallback(patch => { state.current = { ...state.current, ...patch }; setRead(state.current); }, []);
  const updateValue = useCallback(next => {
    setValue(current => current?.updatedAt === next.updatedAt && current?.source === next.source && current?.kind === next.kind ? current : next);
  }, []);
  const retry = useCallback(() => {
    if (!lifecycle.current || document.hidden || writing.current) return Promise.resolve(false);
    if (reading.current) return reading.current.promise;
    const task = { controller: new AbortController(), mounted: lifecycle.current, version: revision.current };
    reading.current = task;
    const current = () => lifecycle.current === task.mounted && reading.current === task && revision.current === task.version && !task.controller.signal.aborted;
    updateRead({ loading: true, error: '' });
    task.promise = (async () => {
      try {
        const next = await api('/appearance', { signal: task.controller.signal });
        if (!current()) return false;
        updateValue(next); updateRead({ known: true, error: '' }); return true;
      } catch (error) {
        if (current()) updateRead({ error: error.message });
        return false;
      } finally {
        if (current()) { reading.current = null; updateRead({ loading: false }); }
      }
    })();
    return task.promise;
  }, [updateRead, updateValue]);
  useEffect(() => {
    lifecycle.current = {};
    void retry(); const timer = setInterval(retry, 60000);
    window.addEventListener('focus', retry);
    return () => {
      lifecycle.current = null; reading.current?.controller.abort(); reading.current = null;
      clearInterval(timer); window.removeEventListener('focus', retry);
    };
  }, [retry]);
  async function save(next) {
    if (!lifecycle.current || !state.current.known || state.current.loading || state.current.error) throw Error('请先刷新并确认已发布背景配置，再执行发布或恢复。');
    if (writing.current) throw Error('背景正在保存，请稍候。');
    const task = { mounted: lifecycle.current, version: ++revision.current }; writing.current = task;
    reading.current?.controller.abort(); reading.current = null;
    const current = () => lifecycle.current === task.mounted && writing.current === task && revision.current === task.version;
    updateRead({ saving: true });
    try {
      const result = await api('/management/appearance', { method: next ? 'PUT' : 'DELETE', ...(next ? { body: JSON.stringify(next) } : {}) });
      if (current()) { updateValue(result); updateRead({ known: true, loading: false, error: '' }); }
      return result;
    } finally {
      if (writing.current === task) writing.current = null;
      if (lifecycle.current === task.mounted && revision.current === task.version) updateRead({ saving: false });
    }
  }
  return { value, source: value?.source?.startsWith('/api/') ? origin + value.source : value?.source || '', save, read, retry };
}
