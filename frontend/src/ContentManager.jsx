import { useCallback, useEffect, useRef, useState } from 'react';
import { ImagePicker } from './ImagePicker';
import { resizeImage } from './resizeImage';
import { resolveMediaUrl } from './api';
import './SiteSearch.css';
import { api } from './api';
import { contentKinds } from './contentKinds';

function Editor({ item, kind, busy, onSave, onCancel, isCurrent }) {
  const [draft, setDraft] = useState(item || { title: '', content: '', url: '', image: '' });
  const [imageBusy,setImageBusy]=useState(false);
  const active = useRef(true), uploadTask = useRef(null), version = useRef(0);
  useEffect(() => { const generation = version; active.current = true; return () => { active.current = false; generation.current++; uploadTask.current?.controller.abort(); }; }, []);
  async function upload(file) {
    if (uploadTask.current) return;
    const task = { controller: new AbortController(), version: ++version.current }; uploadTask.current = task;
    const current = () => active.current && isCurrent() && uploadTask.current === task && version.current === task.version && !task.controller.signal.aborted;
    setImageBusy(true);
    try {
      const image = await resizeImage(file);
      if (!current()) return;
      const result = await api('/content-media', { method: 'POST', signal: task.controller.signal, body: JSON.stringify({ name: file?.name || '', image }) });
      if (current()) setDraft(value => ({ ...value, image: '/api' + result.path }));
    } catch (error) { if (current()) throw error; }
    finally { if (uploadTask.current === task) { uploadTask.current = null; if (active.current && isCurrent()) setImageBusy(false); } }
  }
  return <form className="admin-editor admin-content-editor" onSubmit={event => { event.preventDefault(); if (!busy && !uploadTask.current) onSave({ ...draft }); }}><h3>{item ? '编辑' : '添加'}{contentKinds[kind].title}</h3><label>标题<input value={draft.title} maxLength={120} required onChange={e => setDraft({ ...draft, title: e.target.value })} /></label><label>{kind === 'music' ? '歌手 / 简介' : '内容 / 描述'}<textarea value={draft.content} maxLength={20000} onChange={e => setDraft({ ...draft, content: e.target.value })} /></label><label>{kind === 'music' ? '音频直链（HTTPS）' : '跳转链接（可选，HTTPS）'}<input type="url" value={draft.url} required={kind === 'music'} maxLength={2000} onChange={e => setDraft({ ...draft, url: e.target.value })} /></label><label>{kind === 'photos' ? '照片链接（HTTPS）' : '封面链接（可选，HTTPS）'}<input type="text" value={draft.image} required={kind === 'photos'} maxLength={2000} onChange={e => setDraft({ ...draft, image: e.target.value })} /></label><ImagePicker label="从相册或电脑添加图片" onSelect={upload} disabled={busy||imageBusy} preview={resolveMediaUrl(draft.image)} /><p className="muted">图片选择后会上传为公开素材，保存表单后展示在板块中。使用你有权使用的公开媒体直链。不要填写密码、签名密钥或包含私密凭证的链接。图片和音乐在前台由访客浏览器直接加载。</p><div className="actions"><button className="primary-button" disabled={busy||imageBusy}>保存并发布</button><button type="button" onClick={onCancel} disabled={busy}>取消</button></div></form>;
}
function KindManager({ kind,user }) {
  const [items, setItems] = useState([]); const [editing, setEditing] = useState(undefined); const [busy, setBusy] = useState(false); const [message, setMessage] = useState('');
  const editorVersion = useRef(0), [revision, setRevision] = useState(0);
  function changeEditor(value) { editorVersion.current++; setRevision(editorVersion.current); setEditing(value); }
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
    task.promise = api('/content/' + kind, { signal: task.controller.signal }).then(value => {
      if (!current()) return false;
      setItems(value); return true;
    }).catch(error => {
      if (current()) setLoadError(error.message);
      return false; // The read error remains visible; a failed read never becomes an empty result.
    }).finally(() => {
      if (current()) { read.current = null; setLoading(false); }
    });
    return task.promise;
  }, [kind]);
  useEffect(() => { const generation = editorVersion; active.current = true; load(); return () => { active.current = false; generation.current++; read.current?.controller.abort(); read.current = null; }; }, [load]);
  async function run(action) {
    if (writing.current) return;
    writing.current = true; setBusy(true); setMessage('');
    try { await action(); if (active.current) await load({ replace: true }); }
    catch (error) { if (active.current) setMessage(error.message); }
    finally { writing.current = false; if (active.current) setBusy(false); }
  }
  function save(draft) { run(async () => { const result = await api('/content/' + kind + (draft.item_key ? '/' + draft.item_key : ''), { method: draft.item_key ? 'PATCH' : 'POST', body: JSON.stringify(draft) }); if (active.current) { setMessage(result.message); changeEditor(undefined); } }); }
  function remove(key) { if (!writing.current && window.confirm('确定删除这条内容吗？')) run(async () => { const result = await api('/content/' + kind + '/' + key, { method: 'DELETE' }); if (active.current) { setMessage(result.message); setItems(value => value.filter(item => item.item_key !== key)); if (editing?.item_key === key) changeEditor(undefined); } }); }
  return <><div className="admin-section-heading admin-kind-heading"><div><h3>{contentKinds[kind].title} <span className="admin-count">{items.length} 条</span></h3><p className="muted">{contentKinds[kind].subtitle}</p></div><button className="primary-button" disabled={busy||!user?.permissions?.includes('content.create')} onClick={() => changeEditor(null)}>＋ 添加内容</button></div>{loading && <p className="admin-read-status" role="status">正在加载列表…</p>}{loadError && <div className="notice error" role="alert">列表读取失败：{loadError}。已有数据可能未更新。<button type="button" disabled={loading} onClick={() => load()}>重试加载</button></div>}{message && <p className="notice" role="status">{message}</p>}{editing !== undefined && <Editor key={revision} isCurrent={() => editorVersion.current === revision} kind={kind} item={editing} busy={busy} onSave={save} onCancel={() => changeEditor(undefined)} />}
    {items.map(item => <article className="feedback-item admin-content-item" key={item.item_key}><div className="admin-content-copy"><h3>{item.title}</h3><p>{item.content.slice(0, 180)}</p></div><div className="actions"><button disabled={busy||!user?.permissions?.includes('content.edit')} onClick={() => changeEditor(item)}>编辑</button><button disabled={busy||!user?.permissions?.includes('content.delete')} className="danger" onClick={() => remove(item.item_key)}>删除</button></div></article>)}{!loading && !loadError && !items.length && <p className="empty admin-empty">该板块还没有内容。</p>}
  </>;
}
export function ContentManager({user}) {
  const [kind, setKind] = useState('projects');
  return <><div className="admin-section-heading"><div><p className="admin-eyebrow">内容管理 / 板块</p><h2>板块内容</h2><p className="muted">把项目、照片与日常各自归档。选择板块后添加或编辑内容。</p></div></div><div className="content-kind-tabs" role="group" aria-label="内容板块">{Object.entries(contentKinds).map(([key, config]) => <button key={key} aria-pressed={kind === key} onClick={() => setKind(key)}>{config.title}</button>)}</div><KindManager key={kind} kind={kind} user={user}/></>;
}
