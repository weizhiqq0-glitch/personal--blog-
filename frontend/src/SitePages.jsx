import { lazy } from 'react';
import { SiteSearch } from './SiteSearch';
import { Members } from './Members';
import { UserSettings } from './UserSettings';
import { contentKinds } from './contentKinds';
import { ArticleArchive } from './BlogSidebars';

// Keep related screens in the existing chunks, not one network request per component.
const GithubProjects = lazy(() => import('./GithubProjects').then(module => ({ default: module.GithubProjects })));
const GithubSearch = lazy(() => import('./GithubSearch').then(module => ({ default: module.GithubSearch })));
const GithubRepo = lazy(() => import('./GithubSearch').then(module => ({ default: module.GithubRepo })));
const FoliaPage = lazy(() => import('./FoliaPage').then(module => ({ default: module.FoliaPage })));
const LanGameConnection = lazy(() => import('./LanGameConnection').then(module => ({ default: module.LanGameConnection })));
const PersonalTools = lazy(() => import('./PersonalTools').then(module => ({ default: module.PersonalTools })));
const Toolbox = lazy(() => import('./Toolbox').then(module => ({ default: module.Toolbox })));
const Feedback = lazy(() => import('./Feedback').then(module => ({ default: module.Feedback })));
const ContentPage = lazy(() => import('./ContentPages').then(module => ({ default: module.ContentPage })));
const DailyNews = lazy(() => import('./DailyNews').then(module => ({ default: module.DailyNews })));
const Playground = lazy(() => import('./Playground').then(module => ({ default: module.Playground })));
const GrowthHistory = lazy(()=>import('./GrowthHistory').then(m=>({default:m.GrowthHistory})));
const CursorExperience = lazy(() => import('./CursorExperience').then(module => ({ default: module.CursorExperience })));

export function SitePages({ route, user, token, articles, openArticle, theme, choose, onAvatarUpdated, onSaved, onLogin }) {
  return <>
        {route === '/search' && <SiteSearch openArticle={openArticle} />}{route === '/settings' && <UserSettings user={user} onAvatarUpdated={onAvatarUpdated} theme={theme} choose={choose} onSaved={onSaved} onLogin={onLogin} />}
        {route === '/github' && <GithubProjects />}
        {route === '/github-search' && <GithubSearch />}
        {route.startsWith('/github-repo/') && <GithubRepo key={route} name={route.slice('/github-repo/'.length)} />}
        {route === '/folia' && <FoliaPage />}
        {route === '/tools' && <Toolbox />}
        {['/tools/notes','/tools/ledger'].includes(route) && <PersonalTools key={route + ':' + (user?.id || (token ? 'checking' : 'guest'))} kind={route.split('/').at(-1)} user={user} token={token} onLogin={onLogin} />}
        {route === '/history' && <GrowthHistory/>}
        {route === '/experience' && <CursorExperience />}
        {route === '/members' && <Members user={user} />}
        {route === '/feedback' && <Feedback key={user?.id || 'guest'} user={user} onLogin={onLogin} />}
        {Object.hasOwn(contentKinds, route.slice(1)) && <ContentPage key={route} kind={route.slice(1)} />}
        {(route === '/archive' || route.startsWith('/tags/')) && <ArticleArchive articles={articles} tag={route.startsWith('/tags/') ? (() => { try { return decodeURIComponent(route.slice(6)); } catch { return ''; } })() : ''} openArticle={openArticle} />}
        {route === '/daily' && <DailyNews />}
        {route === '/playground' && <Playground />}
        {route === '/playground/undercover' && <LanGameConnection user={user} />}
  </>;
}
