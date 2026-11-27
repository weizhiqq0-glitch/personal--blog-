import { BlinkStar } from './BlinkStar';
import { Icon } from './Icon';
import { Avatar } from './Avatar';
import { roleNames } from './accountLabels';

// The primary route links stay visible; the full index uses native disclosure.
export function SiteHeader({ route, user, staff, busy, dark, theme, choose, closePanels, showAuth, onLogout }) {
  const secondary = [['/daily','每日60s'],['/playground','游乐场'],['/experience','动效体验'],['/github','GitHub'],['/tools','工具箱'],['/folia','Folia 播放器'],['/members','站员'],['/feedback','问题反馈'],['/photos','照片墙'],['/music','音乐'],['/projects','项目'],['/moments','说说'],['/chatter','碎碎念'],['/friends','友链'],['/about','关于']];
  function navigate(event) { closePanels(); event.currentTarget.closest('details')?.removeAttribute('open'); }
  return <header className="topbar journal-header">
    <div className="masthead"><a className="brand" href="#/" onClick={closePanels}><span className="brand-mark"><BlinkStar /></span><span>mowu的小站<small>生活、代码，与未完成的故事</small></span></a><span className="masthead-note">一份持续生长的个人刊物<small>PERSONAL JOURNAL · EST. 2026</small></span></div>
    <div className="journal-navigation"><nav aria-label="主要导航"><a href="#/" aria-current={route === '/' ? 'page' : undefined} onClick={closePanels}>首页</a><a href="#/archive" aria-current={route === '/archive' ? 'page' : undefined} onClick={closePanels}>文章归档</a><a href="#/search" aria-current={route === '/search' ? 'page' : undefined} onClick={closePanels}>搜索</a>
      <details className="journal-menu" onKeyDown={event=>{if(event.key==='Escape'){event.currentTarget.removeAttribute('open');event.currentTarget.querySelector('summary').focus();}}}><summary>小站目录 <span aria-hidden="true">＋</span></summary><div className="journal-menu-sheet"><p className="eyebrow">选一个方向，继续漫游</p><div>{secondary.map(([path,name],index)=><a key={path} href={'#'+path} onClick={navigate} aria-current={route === path ? 'page' : undefined}><small aria-hidden="true">{String(index+1).padStart(2,'0')}</small>{name}<span aria-hidden="true">↗</span></a>)}</div></div></details>
    </nav><div className="journal-account">{user ? <><span className="account"><Avatar id={user.id} name={user.username} version={user.avatarVersion} /><span>{user.username}<small>{roleNames[user.role]}</small></span></span>{staff && <a className="admin-entry" href="#/admin" onClick={closePanels}>管理后台 ↗</a>}<button disabled={busy} onClick={onLogout}>退出</button></> : <><button className="nav-login" disabled={busy} onClick={()=>showAuth('login')}><Icon name="user" size={16}/>登录</button><button className="nav-register" disabled={busy} onClick={()=>showAuth('register')}>加入小站 <span>↗</span></button></>}
      <button className="icon-button" aria-label={dark?'切换日间模式':'切换夜间模式'} onClick={()=>choose(dark?'light':'dark')}><Icon name={dark?'sun':'moon'}/></button><select className="theme-select" aria-label="主题模式" value={theme} onChange={event=>choose(event.target.value)}><option value="auto">自动昼夜</option><option value="light">始终日间</option><option value="dark">始终夜间</option></select>
    </div></div>
  </header>;
}
