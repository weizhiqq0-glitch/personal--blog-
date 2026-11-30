import { roleNames } from './accountLabels';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import { EmailBudget } from './EmailBudget';

function UserEditor({ account, labels, disabled, save }) {
  const [role, setRole] = useState(account.role);
  const [permissions, setPermissions] = useState(account.overrides);
  function submit(event) {
    event.preventDefault();
    if (disabled) return;
    const body = { role, permissions: { ...permissions },version:account.authorizationVersion };
    const state = value => value === undefined ? '默认（沿用身份与全局规则）' : value ? '允许' : '禁止';
    const changes = Object.entries(labels).filter(([key]) => account.overrides[key] !== body.permissions[key]).map(([key, label]) => label + '：' + state(account.overrides[key]) + ' → ' + state(body.permissions[key]));
    if (account.role !== body.role) changes.unshift('身份：' + roleNames[account.role] + ' → ' + roleNames[body.role]);
    if (!changes.length) return;
    save(body, '高风险操作：修改账号授权\n目标：' + account.username + '（ID ' + account.id + '）\n' + changes.join('\n') + '\n身份变化会重新应用该身份的默认权限；普通用户仍受统一权限限制，不能通过个人授权获得管理权限。\n确认保存以上变更？');
  }
  return <details className="permission-editor"><summary>角色与权限</summary><form onSubmit={submit} className="admin-account-permissions">
    <label>身份<select aria-label="身份" value={role} onChange={event => setRole(event.target.value)} disabled={disabled}><option value="user">用户</option><option value="admin">管理员</option></select></label>
    <p className="muted">“默认”使用该身份的基础权限；管理权限仅对站主与管理员身份生效。普通用户需先提升为管理员才能进入后台。</p>
    <fieldset className="admin-personal-rights"><legend>个人权限覆盖</legend><div className="permission-grid">{Object.entries(labels).map(([key, label]) => <label key={key}>{label}<select aria-label={account.username + '的' + label} value={Object.hasOwn(permissions, key) ? String(permissions[key]) : 'default'} disabled={disabled} onChange={event => setPermissions(value => { const next = { ...value }; if (event.target.value === 'default') delete next[key]; else next[key] = event.target.value === 'true'; return next; })}><option value="default">默认</option><option value="true">允许</option><option value="false">禁止</option></select></label>)}</div></fieldset>
    <button className="primary-button" disabled={disabled}>保存授权</button>
  </form></details>;
}

export function ManagementPanel({ user, onClose, showBudget = true }) {
  const [accounts, setAccounts] = useState([]);
  const [visitors, setVisitors] = useState([]);
  const [labels, setLabels] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const pending = useRef(false);
  const owner = user.role === 'owner';
  const listUsers = owner || user.permissions.includes('user.view');
  const listVisitors = user.permissions.includes('visitor.ban');
  const active = useRef(false), reads = useRef({});
  const [loading, setLoading] = useState({ users: true, visitors: true });
  const [readErrors, setReadErrors] = useState({ users: '', visitors: '' });
  const loadOne = useCallback((name, { replace = false } = {}) => {
    if (!active.current) return Promise.resolve(false);
    if (reads.current[name] && !replace) return reads.current[name].promise;
    reads.current[name]?.controller.abort();
    const task = { controller: new AbortController() }; reads.current[name] = task;
    const current = () => active.current && reads.current[name] === task && !task.controller.signal.aborted;
    setLoading(value => ({ ...value, [name]: true }));
    setReadErrors(value => ({ ...value, [name]: '' }));
    task.promise = api('/management/' + name, { signal: task.controller.signal }).then(value => {
      if (!current()) return false;
      if (name === 'users') { setAccounts(value.users); setLabels(value.permissions); }
      else setVisitors(value);
      return true;
    }).catch(error => {
      if (current()) setReadErrors(value => ({ ...value, [name]: error.message }));
      return false;
    }).finally(() => {
      if (current()) { delete reads.current[name]; setLoading(value => ({ ...value, [name]: false })); }
    });
    return task.promise;
  }, []);
  function load() {
    return Promise.all([listUsers ? loadOne('users', { replace: true }) : null, listVisitors ? loadOne('visitors', { replace: true }) : null]);
  }
  useEffect(() => {
    active.current = true;
    if (listUsers) loadOne('users');
    if (listVisitors) loadOne('visitors');
    return () => { active.current = false; for (const task of Object.values(reads.current)) task.controller.abort(); reads.current = {}; };
  }, [listUsers, listVisitors, loadOne]);
  async function update(path, body, confirmation) {
    if (pending.current) return;
    const payload = JSON.stringify(body);
    if (!window.confirm(confirmation)) return;
    pending.current = true;
    setBusy(true); setError(''); setMessage('');
    try { const result = await api(path, { method: path.endsWith('/ban') ? 'POST' : 'PATCH', body: payload }); if (active.current) { setMessage(result.message); await load(); } }
    catch (e) { if (active.current) setError(e.message); }
    finally { pending.current = false; if (active.current) setBusy(false); }
  }
  function ban(path, banned, target, visitor = false) {
    if (pending.current) return;
    const reason = banned ? window.prompt('封禁 ' + target + ' 的原因（可留空，最多200字）', '') : '';
    if (reason === null) return;
    if (reason.length > 200) { setError('封禁原因最多200字'); return; }
    update(path, { banned, reason,...(!visitor?{version:accounts.find(a=>path.includes('/'+a.id+'/'))?.authorizationVersion}:{}) }, (banned ? '高风险操作：封禁' : '确认解除封禁') + '\n目标：' + target + '\n' + (banned ? (visitor ? '此浏览器访客将被限制访问；清除浏览器数据可能产生新标识。' : '账号将被限制访问，现有登录会话将失效。') + '\n原因：' + (reason || '未填写') : '恢复该对象原有访问能力；不会恢复已失效的登录会话，也不会更改角色与权限。') + '\n确认执行？');
  }
  return <section className="article-card panel management-panel" aria-label="账号管理">
    <div className="section-heading admin-section-heading"><div><p className="eyebrow admin-eyebrow">{owner ? '站主控制台' : '站点管理'}</p><h2>账号与访问管理</h2></div><button onClick={onClose}>返回首页</button></div>
    {error && <div className="notice error" role="alert">{error}</div>}{message && <div className="notice" role="status">{message}</div>}
    {owner && showBudget && <EmailBudget />}
    {listUsers && <section className="admin-account-section" aria-label="账号列表"><h3>账号</h3>{loading.users && <p role="status">正在加载账号…</p>}{readErrors.users && <div className="notice error" role="alert">账号读取失败：{readErrors.users}。已有数据可能未更新。<button disabled={loading.users || busy} onClick={() => loadOne('users')}>重试账号</button></div>}{!loading.users && !readErrors.users && !accounts.length && <p className="empty">暂无账号。</p>}<p className="muted">站主可授权或限制其他账号；管理员只能封禁或解封普通用户。</p>
      {accounts.map(account => <article className="management-row" key={account.id}><div className="admin-account-details"><div className="admin-account-identity"><strong>{account.username}</strong><span className="role-badge">{roleNames[account.role]}</span><span className="admin-account-state">{account.verified ? '已验证' : '待验证'} · {account.banned ? '已封禁' : '正常'}</span></div>{owner&&<p className="admin-account-contact">联系信息：{account.contact || '尚未绑定邮箱'}</p>}{owner && <p className="muted">上次成功登录：{account.lastLogin ? new Date(account.lastLogin.time).toLocaleString('zh-CN') + ' · ' + account.lastLogin.device : '暂无记录（更新后开始记录）'}</p>}{owner&&<details><summary>有效权限与来源</summary><ul>{Object.entries(account.permissionSources||{}).map(([k,v])=><li key={k}>{labels[k]}：{v.allowed?'允许':'拒绝'} · {v.source}</li>)}</ul></details>}{account.banReason && <p className="muted">原因：{account.banReason}</p>}</div>
        {account.id !== user.id && account.role !== 'owner' && (owner || (user.permissions.includes('user.ban')&&account.role === 'user')) && <button className={account.banned ? '' : 'danger'} disabled={busy} onClick={() => ban('/management/users/' + account.id + '/ban', !account.banned, account.username + '（ID ' + account.id + '）')}>{account.banned ? '解除封禁' : '封禁账号'}</button>}
        {owner && account.role !== 'owner' && <UserEditor key={account.id + account.role + JSON.stringify(account.overrides)} account={account} labels={labels} disabled={busy} save={(body, confirmation) => update('/management/users/' + account.id, body, confirmation)} />}
      </article>)}
    </section>}
    {listVisitors && <section className="admin-visitor-section" aria-label="近期浏览器访客"><h3>近期浏览器访客</h3>{loading.visitors && <p role="status">正在加载访客…</p>}{readErrors.visitors && <div className="notice error" role="alert">访客读取失败：{readErrors.visitors}。已有数据可能未更新。<button disabled={loading.visitors || busy} onClick={() => loadOne('visitors')}>重试访客</button></div>}{!loading.visitors && !readErrors.visitors && !visitors.length && <p className="empty">暂无访客。</p>}<p className="muted">仅记录页面可见至少3秒且发生点击、按键或滚动的浏览器；接口检查不计入。此为有效浏览估算，不能保证全部为真人。清除浏览器数据可能产生新标识，最多显示最近100个。</p>
      {visitors.map(visitor => <article className="management-row" key={visitor.key}><div className="admin-account-details"><strong>{visitor.label}</strong><p>{new Date(visitor.lastSeen).toLocaleString('zh-CN')} · {visitor.banned ? '已封禁' : '正常'}</p>{visitor.banReason && <p className="muted">原因：{visitor.banReason}</p>}</div><button className={visitor.banned ? '' : 'danger'} disabled={busy || visitor.current} onClick={() => ban('/management/visitors/' + visitor.key + '/ban', !visitor.banned, visitor.label + '（标识 ' + visitor.key + '）', true)}>{visitor.current ? '当前浏览器' : visitor.banned ? '解除封禁' : '封禁访客'}</button></article>)}
    </section>}
  </section>;
}
