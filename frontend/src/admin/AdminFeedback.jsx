import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { feedbackStatuses } from '../feedbackStatuses';
import { Avatar } from '../Avatar';

function FeedbackEditor({ item, onSave, busy }) {
  const [status, setStatus] = useState(item.status);
  const [reply, setReply] = useState(item.reply || '');
  return <article className="admin-feedback-card">
    <div className="feedback-detail"><div className="feedback-card-top"><span className={'feedback-status status-' + item.status}>{feedbackStatuses[item.status]}</span><time dateTime={new Date(Number(item.created_at)).toISOString()}>{new Date(Number(item.created_at)).toLocaleString('zh-CN')}</time></div><h3>{item.subject}</h3><div className="feedback-author"><Avatar name={item.username} size={28} /><span>{item.username}</span><span className="muted">提交了反馈</span></div><p className="feedback-body">{item.content}</p></div>
    <form className="feedback-reply-form" onSubmit={event => { event.preventDefault(); onSave(item.report_key, { status, reply }); }}><div className="feedback-reply-heading"><h4>处理与回复</h4><span>仅提交者与管理人员可见</span></div><label>处理状态<select value={status} onChange={e => setStatus(e.target.value)}>{Object.entries(feedbackStatuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label><label>回复内容<textarea value={reply} onChange={e => setReply(e.target.value)} maxLength={2000} rows={4} placeholder="写下处理进展，或告诉用户解决方法…" /></label><div className="feedback-reply-footer"><small>{reply.length} / 2000</small><button disabled={busy} className="primary-button">{busy ? '正在保存…' : '保存处理结果'}<span aria-hidden="true">↗</span></button></div></form>
  </article>;
}
export function AdminFeedback({user}) {
  const [items, setItems] = useState([]), [success, setSuccess] = useState(''), [writeError, setWriteError] = useState(''), [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState('all'), [read, setRead] = useState({ loading: true, error: '', known: false });
  const lifecycle = useRef(null), reading = useRef(null), writing = useRef(false);
  const load = useCallback(async (afterSave = false) => {
    if (!lifecycle.current || (writing.current && !afterSave)) return false;
    reading.current?.controller.abort();
    const task = { controller: new AbortController(), lifecycle: lifecycle.current };
    reading.current = task;
    const current = () => lifecycle.current === task.lifecycle && reading.current === task && !task.controller.signal.aborted;
    setRead(value => ({ ...value, loading: true, error: '' }));
    try {
      const value = await api('/management/feedback', { signal: task.controller.signal });
      if (!current()) return false;
      setItems(value); setRead({ loading: false, error: '', known: true }); return true;
    } catch (error) {
      if (!current()) return false;
      if (error.status === 401 || error.status === 403) { setItems([]); setRead({ loading: false, error: error.message, known: false }); }
      else setRead(value => ({ ...value, loading: false, error: error.message }));
      return false;
    } finally { if (current()) reading.current = null; }
  }, []);
  useEffect(() => {
    lifecycle.current = {}; void load();
    return () => { lifecycle.current = null; reading.current?.controller.abort(); reading.current = null; };
  }, [load]);
  function refresh() { if (!writing.current) void load(); }
  async function save(key, body) {
    if (writing.current || !lifecycle.current) return;
    const mounted = lifecycle.current, payload = JSON.stringify(body);
    writing.current = true; reading.current?.controller.abort(); reading.current = null;
    setBusy(true); setWriteError(''); setSuccess(''); setRead(value => ({ ...value, loading: false, error: '' }));
    try {
      await api('/management/feedback/' + key, { method: 'PATCH', body: payload });
      if (lifecycle.current !== mounted) return;
      setSuccess('处理结果已保存。'); await load(true);
    } catch (error) { if (lifecycle.current === mounted) setWriteError(error.message); }
    finally { writing.current = false; if (lifecycle.current === mounted) setBusy(false); }
  }
  const loading = read.loading;
  const visible = items.filter(item => filter === 'all' || item.status === filter);
  return <><div className="admin-section-heading"><div><p className="admin-eyebrow">运营管理 / 反馈收件箱</p><h2>问题反馈</h2><p className="muted">认真听见每一个声音，让小站变得更好。</p></div><button className="admin-refresh" disabled={loading || busy} onClick={refresh}><span aria-hidden="true">↻</span> {loading ? '加载中…' : '刷新列表'}</button></div>
    <div className="feedback-summary">{Object.entries(feedbackStatuses).map(([key,label]) => <div key={key} className={'summary-' + key}><span><i />{label}</span><strong>{read.known ? items.filter(item => item.status === key).length : '—'}<small>条反馈</small></strong></div>)}</div>
    <div className="feedback-list-toolbar"><div className="feedback-filters" role="group" aria-label="筛选反馈">{[['all','全部反馈'],...Object.entries(feedbackStatuses)].map(([key,label]) => <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}<span>{read.known ? key === 'all' ? items.length : items.filter(item => item.status === key).length : '—'}</span></button>)}</div><span className="muted">共 {read.known ? visible.length : '—'} 条</span></div>
    {success && <p className="notice" role="status">{success}</p>}{writeError && <p className="notice error" role="alert">保存失败：{writeError}。输入已保留，可重试保存。</p>}{read.error && <p className="notice error" role="status">列表更新失败：{read.error}。{read.known ? '当前显示上次成功读取的列表，可能未更新。' : '尚未取得反馈列表。'}请点击刷新列表重试。</p>}{loading && <p role="status">{read.known ? '正在刷新列表，当前为上次成功结果…' : '正在整理收件箱…'}</p>}{visible.map(item => <FeedbackEditor key={item.report_key + item.updated_at} item={item} onSave={save} busy={busy||!user?.permissions?.includes('feedback.reply')} />)}{read.known && !loading && !read.error && !visible.length && <div className="admin-feedback-empty"><span aria-hidden="true">✉</span><h3>收件箱很清净</h3><p>{filter === 'all' ? '用户提交的问题与建议，会出现在这里。' : '当前分类暂无反馈。'}</p></div>}
  </>;
}
