import { SiteHeader } from './SiteHeader';
import {ScenePointer} from './ScenePointer';
import {SunCycle} from './SunCycle';
import {SceneTransfer} from './SceneTransfer';
import { HomeHero } from './HomeHero';
import { ArticleFeed } from './ArticleFeed';
import { ArticleReader } from './ArticleReader';
import { lazy, useCallback, useEffect, useRef, useState } from 'react';
import { DeferredPanel } from './DeferredPanel';
import { SitePages } from './SitePages';
import { api } from './api';
import { useBlinkFavicon } from './useBlinkFavicon';
import { RadialNav } from './RadialNav';
import './App.css';
import { usePageVisit } from './usePageVisit';
import { useTheme } from './useTheme';
import { SiteStatus } from './SiteStatus';
import { Pet } from './Pet';
import { usePageTitle } from './usePageTitle';
import { Wallpaper } from './Wallpaper';
import { JournalAmbience } from './JournalAmbience';
import { CursorTrail } from './CursorTrail';
import { usePresence } from './usePresence';
import { useWallpaper } from './useWallpaper';
import { BlogSidebar, BlogRightbar } from './BlogSidebars';
import './BlogTheme.css';
import { AvatarMenu } from './AvatarMenu';
import { SwarmIntro, SwarmIntroBoundary } from './SwarmIntro';
import { useSiteNavigation } from './useSiteNavigation';
import { useArticleFeed } from './useArticleFeed';
import { useArticleReader } from './useArticleReader';
import { isHomeRoute, isArticleListRoute, isManagementRoute } from './routing';
// Related screens share their module; download only on first use.
const AuthDialog = lazy(() => import('./AuthDialog').then(module => ({ default: module.AuthDialog })));
const AdminDashboard = lazy(() => import('./AdminDashboard').then(module => ({ default: module.AdminDashboard })));

export default function App() {
  usePageVisit();
  usePageTitle();
  useBlinkFavicon();
  const { dark, theme, choose,reduce,low,visible:sceneVisible } = useTheme();
  const [keyword, setKeyword] = useState('');
  const [token, setToken] = useState(() => sessionStorage.getItem('blog-token') || '');
  const [user, setUser] = useState(null);
  const wallpaper = useWallpaper();
  usePresence(user);
  const [authMode, setAuthMode] = useState(null);
  const { route, introPhase, finishIntro, revealIntro } = useSiteNavigation();
  useEffect(() => {
    const update = () => document.querySelector('.journal')?.setAttribute('data-cosmic-paused', String(document.hidden));
    update(); document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, [route]);
  const home = isHomeRoute(route);
  const listPage = isArticleListRoute(route);
  const [sessionAttempt, setSessionAttempt] = useState(0);
  useEffect(()=>{if(!token)return;const refresh=()=>{if(!document.hidden)setSessionAttempt(v=>v+1);};const timer=setInterval(refresh,60000);window.addEventListener('focus',refresh);document.addEventListener('visibilitychange',refresh);return()=>{clearInterval(timer);window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh);};},[token]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [errors, setErrors] = useState({});
  const setModuleError = useCallback((module, value) => setErrors(current => ({ ...current, [module]: value })), []);
  const lock = useRef(false);
  const can = permission => user?.permissions?.includes(permission);
  const staff = !user?.needsContactVerification && ['owner', 'admin'].includes(user?.role)&&can('admin.access');
  const admin = staff&&can('article.view')&&can('article.create');
  const [year] = useState(() => new Date().getFullYear());

  const { articles, stats, loading, refresh } = useArticleFeed({ listPage, token, setModuleError });
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    if (token) api('/auth/me', { token, signal: controller.signal }).then(value => { if (active) { setUser(value); setModuleError('session', ''); } }).catch(e => {
      if (active) {
        if (e.status === 401) { setToken(''); setUser(null); sessionStorage.removeItem('blog-token'); setModuleError('session', ''); }
        else setModuleError('session', e.message);
      }
    });
    return () => { active = false; controller.abort(); };
  }, [token, route, sessionAttempt, setModuleError]);

  const reader = useArticleReader({ token, home, setModuleError, run, refresh, setMessage, onClose: () => setAuthMode(null) });
  const { openArticle, closePanels, panel } = reader;

  async function run(action, module = 'auth', active = () => true) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setModuleError(module, ''); setMessage('');
    try { await action(); } catch (e) { if (active()) setModuleError(module, e.message); }
    finally { lock.current = false; setBusy(false); }
  }
  function showAuth(mode) { setAuthMode(mode); setModuleError('auth', ''); }
  function authenticate(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    run(async () => {
      const payload = { username: data.get('username'), password: data.get('password'), contactType: 'email', contact: data.get('contact'), code: data.get('code'), verificationId: data.get('verificationId'), entryCode: data.get('entryCode') };
      const path = data.get('ownerLogin') === 'yes' ? '/auth/owner-login' : authMode === 'bind' ? '/auth/contact' : authMode === 'reset' ? '/auth/password/reset' : '/auth/' + (authMode === 'login' && isManagementRoute(route) ? 'staff-login' : authMode);
      const result = await api(path, { method: 'POST', body: JSON.stringify(payload) });
      if (authMode === 'bind') { setUser(result); setAuthMode(null); setMessage('邮箱绑定成功，账号权限已生效'); await refresh(); return; }
      if (authMode === 'reset') { setAuthMode('login'); setMessage(result.message); return; }
      sessionStorage.setItem('blog-token', result.token); setToken(result.token); setUser(result.user);
      setAuthMode(result.user.needsContactVerification ? 'bind' : null); setMessage('登录成功，欢迎 ' + result.user.username);
    });
  }
  const settingsProps = { user, theme, choose, onLogin: () => showAuth('login'),
    onAvatarUpdated: version => setUser(current => current ? { ...current, avatarVersion: version } : current),
    onSaved: text => { sessionStorage.removeItem('blog-token'); setToken(''); setUser(null); setMessage(text); showAuth('login'); }
  };
  const visible = articles.filter(a => [a.title, a.summary, ...a.tags].join(' ').toLowerCase().includes(keyword.trim().toLowerCase()));
  const sessionNotice = token && errors.session && <div className="notice error" role="alert">账号连接：{errors.session}<button onClick={() => setSessionAttempt(value => value + 1)}>重新连接账号</button></div>;
  if (isManagementRoute(route)) return <div className={dark ? 'page dark admin-page' : 'page admin-page'}>
    {sessionNotice}
    <DeferredPanel key={'admin:' + route}><AdminDashboard user={user} route={route} wallpaper={wallpaper} onLogin={() => showAuth('login')} /></DeferredPanel>
    <RadialNav route={route} onNavigate={closePanels} />
    <div className="admin-account-top"><AvatarMenu user={user} staff={staff} busy={busy} showAuth={showAuth} settings={settingsProps} onLogout={()=>run(async()=>{await api('/auth/logout',{token,method:'POST'});sessionStorage.removeItem('blog-token');setToken('');setUser(null);},'session')}/></div>
    {authMode && <DeferredPanel key={authMode}><AuthDialog key={authMode} mode={authMode} staffOnly={isManagementRoute(route)} busy={busy} error={errors.auth} onClose={() => showAuth(null)} onModeChange={showAuth} onSubmit={authenticate} /></DeferredPanel>}
  </div>;
  return (
    <main data-scene-paused={!sceneVisible||reduce||low} data-scene-quality={low?'low':'full'} className={(dark ? 'page dark journal' : 'page journal') + (wallpaper.source ? ' has-wallpaper' : '') + (reader.detail ? ' is-reading' : '') + (introPhase !== 'done' ? ' cosmic-arriving' : '')}>
      <Wallpaper wallpaper={wallpaper} />
      <JournalAmbience dark={dark} active={introPhase === 'done'} />
      {(!home||reader.detail)&&<div className="scene-reading-anchor" aria-hidden="true"><SunCycle compact/></div>}
      <SceneTransfer/>
      <CursorTrail dark={dark} active={introPhase === 'done' && !authMode&&!reduce&&!low&&!route.includes('experience')} /><ScenePointer active={introPhase==='done'&&!authMode}/>
      {introPhase !== 'done' && <SwarmIntroBoundary onFailure={finishIntro}><SwarmIntro onReveal={revealIntro} onDone={finishIntro} /></SwarmIntroBoundary>}
      <div className={'layout' + (introPhase === 'revealing' ? ' startup-reveal swarm-intro-reveal' : '')} inert={introPhase === 'playing'}>
        <a className="skip-link" href="#articles" onClick={event=>{event.preventDefault();document.querySelector(reader.detail?'.reading-page':home?'#articles':'.journal-content')?.focus();}}>跳到主要内容</a>
        <SiteHeader route={route} user={user} staff={staff} busy={busy} dark={dark} theme={theme} choose={choose} closePanels={closePanels} showAuth={showAuth} settings={settingsProps} onLogout={()=>run(async()=>{
          try { await api('/auth/logout', { token, method: 'POST' }); } catch (e) { if (e.status !== 401) throw e; }
          sessionStorage.removeItem('blog-token'); setToken(''); setUser(null); setMessage('已退出登录');
        }, 'session')} />
        {sessionNotice}
        {listPage && ['articles', 'stats'].map(module => errors[module] && <div key={module} className="notice error" role="alert">{module === 'articles' ? '文章列表：' : '站点统计：'}{errors[module]}<button onClick={() => refresh()}>重新连接</button></div>)}
        {message && <div className="notice" role="status">{message}</div>}
        {user?.needsContactVerification && <div className="notice">账号需要先验证邮箱才能启用操作权限。<button onClick={() => showAuth('bind')}>绑定邮箱</button></div>}
        {home && !reader.detail && <HomeHero stats={stats} onBrowse={closePanels} />}
        <div ref={panel} className="panel-anchor" />
        {authMode && <DeferredPanel key={authMode}><AuthDialog key={authMode} mode={authMode} busy={busy} error={errors.auth} onClose={() => showAuth(null)} onModeChange={showAuth} onSubmit={authenticate} initialEmail={authMode === 'bind' ? user?.contact?.value || '' : ''} /></DeferredPanel>}
        <section className="journal-content" tabIndex={-1}><DeferredPanel key={route}>
        <SitePages route={route} user={user} token={token} articles={articles} openArticle={openArticle} theme={theme} choose={choose} onAvatarUpdated={version => setUser(current => ({ ...current, avatarVersion: version }))} onSaved={settingsProps.onSaved} onLogin={() => showAuth('login')} />
        </DeferredPanel></section>
        {home && <>
        <ArticleReader reader={reader} errors={errors} user={user} can={can} busy={busy} onLogin={() => showAuth('login')} />
        <div className="blog-columns"><ArticleFeed articles={visible} loading={loading} error={errors.articles} keyword={keyword} setKeyword={setKeyword} busy={busy} admin={admin} openArticle={openArticle}/><BlogSidebar articles={articles} stats={stats} user={user}/><BlogRightbar articles={articles} openArticle={openArticle}/></div>
        </>}
        <SiteStatus />
        <footer className="journal-footer"><a href="#/" onClick={closePanels}>mowu<span>的小站</span></a><p>生活没有标准答案，记录就是我的回答。</p><small>© {year} mowu · 用心记录每一天</small><a className="footer-top" href="#/" onClick={()=>window.scrollTo({top:0,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})}>回到起点 ↑</a></footer>
      </div>
      {introPhase !== 'playing' && <RadialNav route={route} onNavigate={closePanels} />}
      <Pet dark={dark} deferred={introPhase !== 'done'} hidden={!!authMode || ['/experience', '/settings', '/security', '/management', '/appearance'].includes(route)} />
    </main>
  );
}
