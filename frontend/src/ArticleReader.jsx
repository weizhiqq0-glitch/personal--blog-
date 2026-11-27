import { articleDocument } from './articleDocument';
import { ArticleBody } from './ArticleBody';
import { Avatar } from './Avatar';
import { roleNames } from './accountLabels';

const date = value => new Date(value).toLocaleString('zh-CN');

export function ArticleReader({ reader, errors, user, can, busy, onLogin }) {
  const { articleLoading, detail, comments, commentsLoading, comment, setComment, closePanels, postComment, removeComment, retryArticle, retryComments } = reader;
  const headings = detail ? articleDocument(detail.content).filter(part => part.type === 'heading') : [];
  function jump(id) { const heading = document.getElementById(id); heading?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' }); heading?.focus({ preventScroll: true }); }
  return <>
        {articleLoading && <p role="status">正在加载文章正文…</p>}
        {errors.article && <div className="notice error" role="alert">文章正文：{errors.article}<button onClick={retryArticle}>重试文章</button></div>}
        {detail && <section className="article-card panel reading-page" aria-label="文章阅读" tabIndex={-1}>
          <button className="read-button" onClick={closePanels}>← 返回文章列表</button>
          <header className="reading-header"><p className="eyebrow">一页日常 / THE JOURNAL</p><p className="article-date">{detail.author} · {date(detail.created_at)}</p><h1>{detail.title}</h1><div className="tags">{detail.tags.map(t => <span key={t}>#{t}</span>)}</div>
          </header><div className="reading-layout">{headings.length > 0 && <details className="reading-index" open><summary>本篇目录 <span aria-hidden="true">↙</span></summary><nav aria-label="文章目录">{headings.map((heading,index)=><button key={heading.id} className={'index-level-'+heading.level} onClick={()=>jump(heading.id)}><small>{String(index+1).padStart(2,'0')}</small>{heading.text}</button>)}</nav></details>}<div className="reading-prose"><ArticleBody content={detail.content}/><p className="reading-end"><span aria-hidden="true">✦</span> 文字到这里，生活还在继续。</p></div></div>
          <section className="comment-section" aria-label="评论区"><h3>{commentsLoading || errors.comments ? '评论' : '评论 · ' + comments.length}</h3>
            {commentsLoading && <p role="status">正在加载评论…</p>}
            {errors.comments && <div className="notice error" role="alert">评论读取失败：{errors.comments}<button onClick={retryComments}>重试评论</button></div>}
            {errors.commentAction && <div className="notice error" role="alert">评论操作失败：{errors.commentAction}</div>}
            {can('comment.create') ? <form onSubmit={postComment}><label>发表你的评论<textarea value={comment} onChange={e => setComment(e.target.value)} maxLength={2000} required placeholder="友善交流，分享你的想法" /></label><button className="primary-button" disabled={busy}>发表评论</button></form> : <p className="muted">{user ? '请完成邮箱绑定；若已绑定，则当前账号暂未开放评论权限。' : '登录后即可参与讨论。'}{!user && <button onClick={onLogin}>去登录</button>}</p>}
            {!commentsLoading && !errors.comments && !comments.length && <p className="muted">还没有评论，来分享第一个想法吧。</p>}
            {comments.map(c => <article key={c.id} className="comment"><div className="comment-heading"><Avatar id={c.user_id} name={c.username} version={c.user_id === user?.id ? user.avatarVersion : 0} /><strong>{c.username}{['owner', 'admin'].includes(c.role) ? ' · ' + roleNames[c.role] : ''}</strong><span>{date(c.created_at)}</span></div><p>{c.content}</p>{(can('comment.moderate') || c.user_id === user?.id) && <button className="read-button danger" disabled={busy} onClick={() => removeComment(c.id)}>删除评论</button>}</article>)}
          </section>
        </section>}
  </>;
}
