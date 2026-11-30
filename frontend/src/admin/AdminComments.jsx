import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';

export function AdminComments({user}) {
  const [items, setItems] = useState([]); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const active = useRef(false), read = useRef(null), writing = useRef(false);
  const load = useCallback(({ replace = false } = {}) => {
    if (!active.current) return Promise.resolve(false);
    if (read.current && !replace) return read.current.promise;
    read.current?.controller.abort();
    const task = { controller: new AbortController() }; read.current = task;
    const current = () => active.current && read.current === task && !task.controller.signal.aborted;
    setLoading(true); setLoadError('');
    task.promise = api('/management/comments', { signal: task.controller.signal }).then(value => {
      if (!current()) return false;
      setItems(value); return true;
    }).catch(error => {
      if (current()) setLoadError(error.message);
      return false; // The read error remains visible; a failed read never becomes an empty result.
    }).finally(() => {
      if (current()) { read.current = null; setLoading(false); }
    });
    return task.promise;
  }, []);
  useEffect(() => { active.current = true; load(); return () => { active.current = false; read.current?.controller.abort(); read.current = null; }; }, [load]);
  async function remove(id) {
    if (writing.current || !window.confirm('确定删除这条评论吗？')) return;
    writing.current = true; setBusy(true); setError('');
    try { await api('/comments/' + id, { method: 'DELETE' }); if (active.current) { setItems(value => value.filter(item => item.id !== id)); await load({ replace: true }); } }
    catch (error) { if (active.current) setError(error.message); }
    finally { writing.current = false; if (active.current) setBusy(false); }
  }
  return <><div className="admin-section-heading"><div><p className="admin-eyebrow">内容管理 / 评论</p><h2>评论管理</h2><p className="muted">显示最近200条评论。按作者与文章查看讨论，删除前请核对正文。</p></div></div>
    {loading && <p className="admin-read-status" role="status">正在加载列表…</p>}{loadError && <div className="notice error" role="alert">列表读取失败：{loadError}。已有数据可能未更新。<button type="button" disabled={loading} onClick={() => load()}>重试加载</button></div>}{error && <p className="notice error">{error}</p>}
    <div className="admin-comment-list">{items.map(item => <article className="feedback-item admin-comment" key={item.id}><header className="admin-comment-meta"><strong>{item.username}</strong><small>评论于 <span>{item.article_title}</span></small></header><p className="admin-comment-body">{item.content}</p><footer className="admin-comment-actions"><button disabled={busy||!user?.permissions?.includes('comment.delete')} className="danger" onClick={() => remove(item.id)}>删除评论</button></footer></article>)}</div>{!loading && !loadError && !items.length && <p className="empty admin-empty">暂无评论。</p>}</>;
}
