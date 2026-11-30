import { useId, useState } from 'react';
import { api } from './api';
import {useScene} from './scene-context';
import { AvatarSettings } from './AvatarSettings';

export function UserSettings({ user, theme, choose, onSaved, onAvatarUpdated, compact = false, onLogin }) {
  const headingId = useId();const scene=useScene();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(event) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const password = data.get('newPassword');
    if (password !== data.get('confirmPassword')) { setError('两次新密码不一致'); return; }
    setBusy(true); setError('');
    try {
      const result = await api('/auth/settings', { method: 'PATCH', body: JSON.stringify({ username: data.get('username'), currentPassword: data.get('currentPassword'), ...(password ? { newPassword: password } : {}) }) });
      form.reset(); onSaved(result.message);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  return <section className="article-card panel settings-page">{!compact && <h1>我的设置</h1>}
    <section className="settings-group" aria-labelledby={headingId + '-appearance'}><h2 id={headingId + '-appearance'}>外观</h2>
    <label>显示主题<select value={theme} onChange={event => choose(event.target.value)}><option value="auto">随时间切换</option><option value="light">始终日间</option><option value="dark">始终夜间</option></select></label>
    <p className="muted settings-help">自动模式按北京时间切换，06:00—18:00 为日间。</p>
    <label className="scene-effects-control"><input type="checkbox" checked={scene.effects} onChange={e=>scene.chooseEffects(e.target.checked)}/>启用轻量场景动效（系统减少动态效果仍优先）</label>
    <label>场景质量<select aria-label="场景质量" value={scene.quality} onChange={e=>scene.chooseQuality(e.target.value)}><option value="auto">自动（低配置静态降级）</option><option value="full">标准轻动效</option><option value="low">低档（静态景观、关闭拖尾与视差）</option></select></label>
    {user?.permissions?.includes('appearance.view') && user?.permissions?.includes('admin.access') && <a className="primary-button" href="#/admin/appearance">管理全站背景 →</a>}
    </section><section className="settings-group" aria-labelledby={headingId + '-account'}><h2 id={headingId + '-account'}>账号资料</h2>{!user ? <p className="settings-login-prompt">登录后可编辑账号资料。{onLogin ? <button className="read-button" onClick={onLogin}>去登录 →</button> : <a href="#/" className="read-button">返回首页登录 →</a>}</p> : <>{user && <AvatarSettings user={user} onUpdated={onAvatarUpdated} />}<p>已绑定邮箱：{user.contact?.value || '尚未绑定'}</p><p className="muted">邮箱更换需另行核验，这里不提供直接覆盖。</p>
      <form key={user.id + user.username} onSubmit={save}>
        <label>用户名<input name="username" defaultValue={user.username} minLength={2} maxLength={32} required autoComplete="username" /></label>
        <label>当前密码<input name="currentPassword" type="password" required maxLength={128} autoComplete="current-password" /></label>
        <label>新密码（不改可留空，6—14位）<input name="newPassword" type="password" minLength={6} maxLength={14} autoComplete="new-password" /></label>
        <label>确认新密码<input name="confirmPassword" type="password" minLength={6} maxLength={14} autoComplete="new-password" /></label>
        {error && <p className="notice error" role="alert">{error}</p>}
        <p className="muted">保存账号资料后，所有设备需要重新登录。用户名不能与其他账号重复。</p>
        <button className="primary-button" disabled={busy || user.needsContactVerification}>{busy ? '保存中…' : '保存账号资料'}</button>
      </form></>}</section>
  </section>;
}
