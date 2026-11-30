import { useRef, useState } from 'react';
import { RolePermissions } from './RolePermissions';
import { ManagementPanel } from './ManagementPanel';
import { EmailBudget } from './EmailBudget';
import { LoginReports } from './LoginReports';
import './AdminDashboard.css';
import { OwnerReportNotice } from './OwnerReportNotice';
import { AdminMembers } from './AdminMembers';
import { WallpaperSettings } from './WallpaperSettings';
import { ContentManager } from './ContentManager';

import { AdminArticles } from './admin/AdminArticles';
import { AdminComments } from './admin/AdminComments';
import { AdminMedia } from './admin/AdminMedia';
import { AdminFeedback } from './admin/AdminFeedback';
import { AdminOverview } from './admin/AdminOverview';

export function AdminDashboard({ user, route, onLogin, wallpaper }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuToggle = useRef(null);
  const owner = user?.role === 'owner';
  const can = permission => user?.permissions?.includes(permission) && !user.needsContactVerification;
  const sections = [
    ['overview', '站点概览', true], ['articles', '文章管理', can('article.view')], ['comments', '评论管理', can('comment.view')],
    ['users', '账号与访客', owner || can('user.view') || can('visitor.ban')], ['feedback', '问题反馈', can('feedback.view')], ['permissions', '权限管理', owner], ['quota', '额度与用量', owner], ['security', '登录报备', owner],
    ['content', '板块内容', can('content.view')], ['media', '图片资源', owner], ['appearance', '全站背景', can('appearance.view')], ['members', '成员列表', can('members.view')],
  ];
  const allowed = user && !user.needsContactVerification && ['owner', 'admin'].includes(user.role)&&can('admin.access');
  const active = route === '/management' ? 'users' : route.split('/')[2] || 'overview';
  const icons = { permissions: '⚿', overview: '◫', articles: '▤', comments: '☷', users: '♙', feedback: '✉', quota: '◴', security: '◇', content: '▦', media: '▧', appearance: '◈', members: '♧' };
  const groups = [
    ['工作台', ['overview']], ['内容管理', ['articles', 'comments', 'content']],
    ['用户与权限', ['users', 'members', 'permissions']], ['运营管理', ['feedback', 'quota', 'security']],
    ['外观管理', ['appearance', 'media']],
  ];
  function closeMenu() { setMenuOpen(false); menuToggle.current?.focus(); }
  return <div className="admin-shell"><a className="admin-skip-link" href="#admin-main" onClick={event => { event.preventDefault(); document.getElementById('admin-main')?.focus(); }}>跳到管理内容</a><aside className="admin-sidebar">
    <div className="admin-brand-row"><a className="admin-logo" href="#/admin">MOWU<span>小站 · 管理工作台</span></a>{allowed && <button ref={menuToggle} className="admin-menu-toggle" aria-label={menuOpen ? '收起管理菜单' : '展开管理菜单'} aria-expanded={menuOpen} aria-controls="admin-navigation" onClick={() => setMenuOpen(value => !value)}>{menuOpen ? '收起' : '目录'}<span aria-hidden="true">{menuOpen ? '−' : '+'}</span></button>}</div>
    <nav id="admin-navigation" aria-label="管理后台导航" className={menuOpen ? 'is-open' : ''} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); closeMenu(); } }}>
      {groups.map(([title, ids]) => {
        const visible = ids.map(id => sections.find(section => section[0] === id)).filter(([, , enabled]) => enabled && allowed);
        return visible.length > 0 && <section className="admin-nav-group" key={title}><h2>{title}</h2>{visible.map(([id, label]) => <a key={id} href={'#/admin/' + id} aria-current={active === id ? 'page' : undefined} onClick={closeMenu}><span className="admin-nav-label"><span className="admin-nav-icon" aria-hidden="true">{icons[id]}</span>{label}</span><span className="admin-nav-chevron" aria-hidden="true">↗</span></a>)}</section>;
      })}
    </nav><a className="admin-return" href="#/">返回博客前台 <span aria-hidden="true">↗</span></a></aside><div className="admin-workspace"><header className="admin-header"><span><span className="admin-header-caption">管理工作台</span><span className="admin-breadcrumb"> / {sections.find(([id]) => id === active)?.[1] || '页面不存在'}</span></span><span className="admin-header-user"><span className="admin-header-avatar">{user?.username?.slice(0, 1).toUpperCase() || 'M'}</span><span>{user?.username || '尚未登录'}<small>{allowed ? (owner ? '站主' : '管理员') : '管理工作台'}</small></span></span></header><main id="admin-main" tabIndex={-1} className={'admin-content admin-view-' + active}>
    {!allowed ? <><h1>管理后台</h1><p>{user ? '当前账号尚未验证，或没有后台管理权限。' : '请先登录站主或管理员账号。'}</p>{!user && <button className="primary-button" onClick={onLogin}>登录账号</button>}</> : !sections.some(([id, , enabled]) => id === active && enabled) ? <p>该页面不存在或当前账号没有权限。</p> : <>
      <OwnerReportNotice user={user} route={route} />
      {active === 'permissions' && <RolePermissions />}{active === 'members' && <AdminMembers />}{active === 'appearance' && <WallpaperSettings wallpaper={wallpaper} user={user}/>}{active === 'overview' && <AdminOverview />}{active === 'articles' && <AdminArticles user={user}/>}{active === 'comments' && <AdminComments user={user}/>}{active === 'users' && <ManagementPanel user={user} onClose={() => { window.location.hash = '/admin'; }} showBudget={false} />}{active === 'feedback' && <AdminFeedback user={user}/>}{active === 'quota' && <><h2>额度与用量</h2><p className="muted">这里显示 EmailJS 邮件额度估算与防刷限制，并非现金余额。</p><EmailBudget /></>}{active === 'security' && <LoginReports />}{active === 'content' && <ContentManager user={user}/>}{active === 'media' && <AdminMedia />}
    </>}
  </main></div></div>;
}
