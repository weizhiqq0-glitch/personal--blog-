import { articleExcerpt } from './articleDocument';
import { Icon } from './Icon';
import { resolveMediaUrl } from './api';

// No extra detail requests: use a cover only if the existing summary contains one.
function ArticleCover({ article, index }) {
  const match = /!\[[^\]\n]{0,120}\]\((https:\/\/[^\s)]+|\/api\/content-media\/[a-f0-9]{32})\)/.exec(article.summary || '');
  return <div className={'article-cover cover-tone-' + index % 3} aria-hidden="true">{match ? <img src={resolveMediaUrl(match[1])} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer"/> : <><span className="cover-edition">日常切片 / {String(index+1).padStart(2,'0')}</span><span className="cover-orbit"/><span className="cover-horizon"/><span className="cover-glyph">{Array.from(article.tags[0] || '记')[0]}</span><span className="cover-signature">mowu / notes</span></>}</div>;
}
export function ArticleFeed({ articles, loading, error, keyword, setKeyword, busy, admin, openArticle }) {
  return <section id="articles" tabIndex={-1} className="journal-feed" aria-labelledby="feed-title"><div className="section-heading"><div><p className="eyebrow">01 / 最新记录</p><h2 id="feed-title">最近写了什么<span className="section-heading-note">一些生活，一些想法。</span></h2></div><label className="search"><Icon name="search" size={18}/><input aria-label="搜索文章或标签" value={keyword} onChange={event=>setKeyword(event.target.value)} placeholder="在记录里找一找"/></label></div>
    {loading ? <p className="empty" role="status">正在加载文章…</p> : <><div className="article-grid">{articles.map((article,index)=><article key={article.id} className={'article-card journal-story'+(index===0?' story-featured':'')}><ArticleCover article={article} index={index}/><div className="story-copy"><p className="article-date"><span>{new Date(article.created_at).toLocaleDateString('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit'})}</span><span>{article.comment_count}条评论</span></p><h3>{article.title}</h3><p className="article-summary">{articleExcerpt(article.summary)}</p><div className="article-footer"><div className="tags">{article.tags.map(tag=><a href={'#/tags/'+encodeURIComponent(tag)} key={tag}>#{tag}</a>)}</div><button className="read-button" disabled={busy} onClick={()=>openArticle(article.id)}>阅读 →</button></div></div></article>)}</div>{!articles.length&&!error&&<div className="empty"><span className="empty-icon"><Icon name="book" size={32}/></span><h3>{keyword?'没有找到这篇故事':'故事，从这里开始'}</h3><p>{keyword?'换个词试试，或许会有新的发现。':'第一篇文章正在酝酿，值得记录的日子都不必着急。'}</p>{admin&&!keyword&&<button className="read-button" onClick={()=>{window.location.hash='/admin/articles';}}>写下第一篇文章 →</button>}</div>}</>}
  </section>;
}
