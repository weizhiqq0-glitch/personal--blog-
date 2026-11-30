import { ImagePicker } from '../ImagePicker';
import { resizeImage } from '../resizeImage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';

export function AdminArticles({user}) {
  const can=k=>user?.role==='owner'||user?.permissions?.includes(k);
  const active = useRef(false), read = useRef(null), writing = useRef(false);
  const [articles, setArticles] = useState([]);
  const [draft, setDraft] = useState(null);
  const [imageBusy,setImageBusy]=useState(false);
  const draftVersion = useRef(0), upload = useRef(null), detail = useRef(null);
  const [revision, setRevision] = useState(0), [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState(''), [detailTarget, setDetailTarget] = useState(null);
  function changeDraft(value) {
    draftVersion.current++; upload.current?.controller.abort(); detail.current?.controller.abort();
    upload.current = null; detail.current = null; setImageBusy(false); setDetailLoading(false); setDetailError(''); setDetailTarget(null);
    setRevision(draftVersion.current); setDraft(value);
  }
  async function addImage(file) {
    if (upload.current || writing.current || !draft) return;
    const task = { controller: new AbortController(), version: draftVersion.current }; upload.current = task;
    const current = () => active.current && upload.current === task && draftVersion.current === task.version && !task.controller.signal.aborted;
    setImageBusy(true);
    try {
      const image = await resizeImage(file);
      if (!current()) return;
      const result = await api('/content-media', { method: 'POST', signal: task.controller.signal, body: JSON.stringify({ purpose: 'article', name: file?.name || '', image }) });
      if (current()) setDraft(value => value ? { ...value, content: value.content + '\n![图片](/api' + result.path + ')\n' } : value);
    } catch (error) { if (current()) throw error; }
    finally { if (upload.current === task) { upload.current = null; if (active.current) setImageBusy(false); } }
  }
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const load = useCallback(({ replace = false } = {}) => {
    if (!active.current) return Promise.resolve(false);
    if (read.current && !replace) return read.current.promise;
    read.current?.controller.abort();
    const task = { controller: new AbortController() }; read.current = task;
    const current = () => active.current && read.current === task && !task.controller.signal.aborted;
    setLoading(true); setLoadError('');
    task.promise = api('/management/articles', { signal: task.controller.signal }).then(value => {
      if (!current()) return false;
      setArticles(value); return true;
    }).catch(error => {
      if (current()) setLoadError(error.message);
      return false; // The read error remains visible; a failed read never becomes an empty result.
    }).finally(() => {
      if (current()) { read.current = null; setLoading(false); }
    });
    return task.promise;
  }, []);
  useEffect(() => { active.current = true; load(); return () => { active.current = false; upload.current?.controller.abort(); detail.current?.controller.abort(); read.current?.controller.abort(); read.current = null; }; }, [load]);
  async function run(action) {
    if (writing.current) return;
    writing.current = true; setBusy(true); setMessage('');
    try { await action(); }
    catch (error) { if (active.current) setMessage(error.message); }
    finally { writing.current = false; if (active.current) setBusy(false); }
  }
  async function edit(id) {
    if (writing.current) return;
    changeDraft(null);
    const task = { controller: new AbortController(), version: draftVersion.current }; detail.current = task;
    const current = () => active.current && detail.current === task && draftVersion.current === task.version && !task.controller.signal.aborted;
    setDetailTarget(id); setDetailLoading(true);
    try {
      const article = await api('/management/articles/' + id, { signal: task.controller.signal });
      if (current()) setDraft({ ...article, tags: article.tags.join('，') });
    } catch (error) { if (current()) setDetailError(error.message); }
    finally { if (current()) { detail.current = null; setDetailLoading(false); } }
  }
  function save(event) {
    event.preventDefault(); if (!draft || upload.current || detail.current) return; run(async () => {
      await api('/articles' + (draft.id ? '/' + draft.id : ''), { method: draft.id ? 'PUT' : 'POST', body: JSON.stringify({ title: draft.title, content: draft.content, tags: draft.tags.split(/[,，]/).map(tag => tag.trim()).filter(Boolean) }) });
      if (active.current) { changeDraft(null); setMessage('文章已保存'); await load({ replace: true }); }
    });
  }
  function remove(id) { if (!writing.current && window.confirm('删除文章及其评论？此操作不可撤销。')) run(async () => { await api('/articles/' + id, { method: 'DELETE' }); if (active.current) { setArticles(value => value.filter(article => article.id !== id)); if (draft?.id === id || detailTarget === id) changeDraft(null); setMessage('文章已删除'); await load({ replace: true }); } }); }
  return <><div className="admin-section-heading"><div><p className="admin-eyebrow">内容管理 / 文章</p><h2>文章管理</h2><p className="muted">写作、编辑与发布，在这里整理小站的文字。</p></div><button className="primary-button" disabled={busy||!can('article.create')} onClick={() => changeDraft({ title: '', content: '', tags: '' })}>＋ 发布文章</button></div>
    {loading && <p role="status">正在加载列表…</p>}{loadError && <div className="notice error" role="alert">列表读取失败：{loadError}。已有数据可能未更新。<button type="button" disabled={loading} onClick={() => load()}>重试加载</button></div>}{detailLoading && <p role="status">正在读取文章…</p>}{detailError && <div className="notice error" role="alert">文章读取失败：{detailError}<button type="button" disabled={busy || detailLoading} onClick={() => edit(detailTarget)}>重试文章</button></div>}{message && <p className="notice" role="status">{message}</p>}
    {draft && <form onSubmit={save} className="admin-editor"><h3>{draft.id ? '编辑文章' : '新建文章'}</h3><label>标题<input value={draft.title} maxLength={120} required onChange={e => setDraft({ ...draft, title: e.target.value })} /></label><label>标签<input value={draft.tags} onChange={e => setDraft({ ...draft, tags: e.target.value })} placeholder="用逗号分隔，最多8个" /></label><label>正文<textarea className="editor" value={draft.content} maxLength={50000} required onChange={e => setDraft({ ...draft, content: e.target.value })} /></label><ImagePicker key={revision} label="添加正文图片" onSelect={addImage} disabled={busy||imageBusy||!can('media.upload')} /><div className="actions"><button className="primary-button" disabled={busy||imageBusy}>保存并发布</button><button type="button" disabled={busy} onClick={() => changeDraft(null)}>取消</button></div></form>}
    <div className="admin-table-wrap" role="region" aria-label="文章列表，可左右滚动" tabIndex={0}><table><caption className="admin-table-hint">窄屏可左右滑动，查看全部列与操作。</caption><thead><tr><th>标题</th><th>作者</th><th>评论</th><th>操作</th></tr></thead><tbody>{articles.map(article => <tr key={article.id}><td>{article.title}</td><td>{article.author}</td><td>{article.comment_count}</td><td className="table-actions"><button disabled={busy||!can('article.edit')} onClick={() => edit(article.id)}>编辑</button><button disabled={busy||!can('article.delete')} className="danger" onClick={() => remove(article.id)}>删除</button></td></tr>)}</tbody></table>{!loading && !loadError && !articles.length && <p className="empty">暂无文章，点击“发布文章”开始。</p>}</div>
  </>;
}
