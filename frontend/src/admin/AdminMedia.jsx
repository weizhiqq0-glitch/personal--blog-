import { useCallback, useEffect, useRef, useState } from 'react';
import { api, apiMediaUrl } from '../api';

export function AdminMedia() {
  const [items, setItems] = useState([]); const [error, setError] = useState(''); const [busy, setBusy] = useState('');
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
    task.promise = api('/content-media/management', { signal: task.controller.signal }).then(value => {
      if (!current()) return false;
      setItems(value.items || []); return true;
    }).catch(error => {
      if (current()) setLoadError(error.message);
      return false; // The read error remains visible; a failed read never becomes an empty result.
    }).finally(() => {
      if (current()) { read.current = null; setLoading(false); }
    });
    return task.promise;
  }, []);
  useEffect(() => { active.current = true; load(); return () => { active.current = false; read.current?.controller.abort(); read.current = null; }; }, [load]);
  async function remove(item) {
    if (writing.current || !item.canDelete || !window.confirm('确定删除这张无引用图片吗？删除后不可恢复。')) return;
    writing.current = true; setBusy(item.id); setError('');
    try { await api('/content-media/management/' + item.id, { method: 'DELETE', body: JSON.stringify({ confirm: item.id }) }); if (active.current) { setItems(value => value.filter(value => value.id !== item.id)); await load({ replace: true }); } }
    catch (error) { if (active.current) setError(error.message); }
    finally { writing.current = false; if (active.current) setBusy(''); }
  }
  const status = { used: '使用中', waiting: '等待期', orphan: '可清理', unknown: '归属待确认' };
  return <><div className="admin-section-heading"><div><p className="admin-eyebrow">外观管理 / 媒体库存</p><h2>图片资源</h2><p className="muted">上传满7天且当前无引用的共用图片可由站主手动清理；归属不明、头像和当前背景会保留。</p></div><button className="admin-refresh" disabled={!!busy || loading} onClick={() => load()}>↻ 刷新列表</button></div>
    {loading && <p className="admin-read-status" role="status">正在加载列表…</p>}{loadError && <div className="notice error" role="alert">列表读取失败：{loadError}。已有数据可能未更新。<button type="button" disabled={loading} onClick={() => load()}>重试加载</button></div>}{error && <p className="notice error" role="alert">{error}</p>}
    <div className="admin-table-wrap" role="region" aria-label="图片资源列表，可左右滚动" tabIndex={0}><table><caption className="admin-table-hint">窄屏可左右滑动，查看全部列与操作；键盘聚焦此区域后可用方向键横向滚动。</caption><thead><tr><th>预览</th><th>资源</th><th>类型</th><th>大小</th><th>引用</th><th>上传时间</th><th>状态</th><th>操作</th></tr></thead><tbody>{items.map(item => <tr key={item.id}><td><img src={apiMediaUrl(item.url.slice(4))} alt="" loading="lazy" decoding="async" width="48" height="48" className="admin-media-thumbnail" /></td><td className="admin-media-name"><strong>{item.name || item.id.slice(0, 12)}</strong><small className="muted">{item.mime}</small></td><td>{({article:'文章',site:'板块',avatar:'头像',background:'背景',unknown:'历史媒体'})[item.type] || item.type}</td><td>{Math.max(0, Number(item.size || 0) / 1024).toFixed(1)} KB</td><td>{Object.values(item.references || {}).reduce((sum, value) => sum + Number(value || 0), 0)}</td><td>{new Date(item.uploadedAt).toLocaleString('zh-CN')}</td><td><span className={'media-status media-' + item.status}>{status[item.status] || item.status}</span></td><td className="admin-media-action">{item.canDelete ? <button className="danger" disabled={!!busy} onClick={() => remove(item)}>{busy === item.id ? '删除中…' : '删除'}</button> : <span className="muted">不可删除</span>}</td></tr>)}</tbody></table>{!loading && !loadError && !items.length && <p className="empty admin-empty">暂无图片资源。</p>}</div></>;
}
