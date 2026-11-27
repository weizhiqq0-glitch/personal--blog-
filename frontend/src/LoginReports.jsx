import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';

export function LoginReports() {
  const [status, setStatus] = useState(null);
  const [reports, setReports] = useState([]);
  const [read, setRead] = useState({ phase: 'checking', error: '', ready: false });
  const [bindError, setBindError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const lifecycle = useRef(null), reading = useRef(null), binding = useRef(false);
  const load = useCallback(async () => {
    if (!lifecycle.current) return false;
    reading.current?.controller.abort();
    const task = { controller: new AbortController(), lifecycle: lifecycle.current };
    reading.current = task;
    const current = () => lifecycle.current === task.lifecycle && reading.current === task && !task.controller.signal.aborted;
    setRead({ phase: 'checking', error: '', ready: false });
    try {
      const state = await api('/management/device-status', { signal: task.controller.signal });
      if (!current()) return false;
      setStatus(state);
      if (!state.trusted) {
        setReports([]);
        setRead({ phase: 'idle', error: '', ready: false });
        return true;
      }
      setRead({ phase: 'reports', error: '', ready: false });
      const list = await api('/management/login-reports', { signal: task.controller.signal });
      if (!current()) return false;
      setReports(list);
      setRead({ phase: 'idle', error: '', ready: true });
      return true;
    } catch (error) {
      if (!current()) return false;
      if (error.status === 401 || error.status === 403) {
        setReports([]);
        setStatus(state => state ? { ...state, trusted: false, enrollmentAvailable: false } : null);
      }
      setRead({ phase: 'idle', error: error.message, ready: false });
      return false;
    } finally {
      if (current()) reading.current = null;
    }
  }, []);
  useEffect(() => {
    const mounted = {};
    lifecycle.current = mounted;
    const check = () => { if (lifecycle.current === mounted && !document.hidden && !binding.current) void load(); };
    check(); const timer = setInterval(check, 30000);
    window.addEventListener('focus', check);
    return () => {
      lifecycle.current = null;
      reading.current?.controller.abort(); reading.current = null;
      clearInterval(timer); window.removeEventListener('focus', check);
    };
  }, [load]);
  async function bind(event) {
    event.preventDefault();
    if (binding.current || !lifecycle.current) return;
    const mounted = lifecycle.current;
    const form = event.currentTarget;
    const currentPassword = new FormData(form).get('currentPassword');
    const setupCode = new FormData(form).get('setupCode');
    binding.current = true;
    reading.current?.controller.abort(); reading.current = null;
    setBusy(true); setBindError(''); setMessage('');
    try {
      if (!localStorage.getItem('mowu-owner-device')) localStorage.setItem('mowu-owner-device', Array.from(crypto.getRandomValues(new Uint8Array(32)), x => x.toString(16).padStart(2, '0')).join(''));
      await api('/management/trusted-device', { method: 'POST', body: JSON.stringify({ currentPassword, setupCode }) });
      if (lifecycle.current !== mounted) return;
      form.reset(); setMessage('设备已绑定成功，正在刷新报备状态。');
      const refreshed = await load();
      if (lifecycle.current === mounted) setMessage(refreshed ? '设备已绑定成功。' : '设备已绑定成功，但状态刷新失败；请重试读取，无需重复绑定。');
    } catch (error) { if (lifecycle.current === mounted) setBindError(error.message); }
    finally { binding.current = false; if (lifecycle.current === mounted) setBusy(false); }
  }
  const loading = read.phase !== 'idle';
  return <section className="article-card panel admin-login-reports"><div className="admin-section-heading"><div><p className="eyebrow admin-eyebrow">运营管理 / 设备安全</p><h1>站主登录报备</h1></div></div>
    <p className="muted">其他浏览器成功登录站主账号时生成报备，仅已绑定浏览器登录站主后能查看。每30秒检查一次；保留90天，最多显示100条，不记录地点。</p>
    {bindError && <p className="notice error" role="alert">绑定失败：{bindError}</p>}
    {message && <p className="notice" role="status">{message}</p>}
    {read.error && <p className="notice error" role="alert">报备读取或更新失败：{read.error}。{status?.trusted && reports.length > 0 ? '当前显示上次成功读取的记录，可能未更新。' : '尚不能确认当前报备结果。'}<button disabled={busy} onClick={load}>重试读取</button></p>}
    {loading && <p role="status">{read.phase === 'checking' ? '正在检查设备…' : reports.length ? '正在刷新报备，当前显示上次成功读取的记录…' : '正在读取登录报备…'}</p>}
    {status?.trusted ? <><p className="notice">当前浏览器是唯一报备查看设备。</p><button disabled={busy} onClick={load}>刷新报备</button>
      <div aria-busy={loading}>{reports.map(report => <article className="management-row" key={report.id}><strong>其他设备登录</strong><p><time dateTime={new Date(report.time).toISOString()}>{new Date(report.time).toLocaleString('zh-CN')}</time></p><p className="admin-device-description">{report.device}</p></article>)}{!loading && read.ready && !read.error && !reports.length && <p className="empty">暂无其他设备登录记录。</p>}</div></> : status?.enrollmentAvailable ? <form className="admin-device-enrollment" onSubmit={bind}><h2>绑定这台设备</h2><p>输入当前站主密码，将本浏览器绑定为唯一报备查看设备。清除浏览器数据会丢失凭证，需要通过本机工具恢复。</p>{status.requiresSetupCode && <label>本机绑定授权码<input type="password" name="setupCode" autoComplete="off" required maxLength={128} /></label>}<label>当前站主密码<input type="password" name="currentPassword" autoComplete="current-password" required maxLength={128} /></label><button className="primary-button" disabled={busy || loading}>{busy ? '绑定中…' : '绑定当前浏览器'}</button></form> : status && <p className="notice">{status.bound ? '此浏览器没有查看报备的权限，请使用已绑定的本机浏览器。' : '尚未绑定设备，请在本机测试服务中完成绑定。'}</p>}
  </section>;
}
