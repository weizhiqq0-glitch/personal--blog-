import { articleExcerpt } from './articleDocument';
import { useEffect, useState } from 'react';
import { api } from './api';
import { contentKinds } from './contentKinds';
import './SiteSearch.css';
const pages=[['/','首页'],['/archive','文章归档'],['/daily','每日60s 新闻'],['/github','GitHub 开源精选'],['/github-search','GitHub 仓库搜索'],['/tools','工具箱 文件转换'],['/tools/notes','记事本 笔记'],['/tools/ledger','轻量记账 收支'],['/folia','Folia 音乐播放器 歌词'],['/members','站员'],['/feedback','问题反馈'],['/settings','用户设置 头像 密码'],['/history','成长历程 世界树 星图'],['/playground','游乐场 AI游戏'],['/playground/undercover','谁是卧底 局域网游戏'],...Object.entries(contentKinds).map(([key,value])=>['/'+key,value.title])];
export function SiteSearch({ openArticle }) {
  const [query,setQuery]=useState(''),[results,setResults]=useState([]),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  const [attempt,setAttempt]=useState(0);
  const q=query.trim().toLowerCase();
  useEffect(()=>{
    let active=true;
    const controller=new AbortController();
    if(!q)return()=>{active=false;controller.abort();};
    const timer=setTimeout(async()=>{
      try{
        const data=await api('/search?q='+encodeURIComponent(q),{signal:controller.signal});
        if(active)setResults([...data.articles.map(item=>({...item,key:'article-'+item.id,type:'文章'})),...data.content.map(item=>({key:item.item_key,title:item.title,summary:item.content.slice(0,160),path:'/'+item.kind,type:contentKinds[item.kind]?.title||'板块'}))]);
      }catch(e){if(active){setResults([]);setMessage(e.message);}}
      finally{if(active)setBusy(false);}
    },350);
    return()=>{active=false;clearTimeout(timer);controller.abort();};
  },[q,attempt]);
  function changeQuery(value){
    if(value.trim().toLowerCase()!==q){setResults([]);setMessage('');setBusy(!!value.trim());}
    setQuery(value);
  }
  function retry(){setResults([]);setMessage('');setBusy(true);setAttempt(value=>value+1);}
  const links=q?pages.filter(([,name])=>name.toLowerCase().includes(q)):pages;
  return <section className="article-card panel site-search" aria-labelledby="site-search-title"><header className="search-masthead"><p className="eyebrow">INDEX / 给好奇心一个方向</p><h1 id="site-search-title">搜索小站<span aria-hidden="true">↗</span></h1><p className="muted">找文章、标签、照片描述、板块内容，或直接跳转到需要的功能。</p></header><label className="search-field">想找什么？<span><input type="search" value={query} maxLength={80} onChange={e=>changeQuery(e.target.value)} placeholder="例如：生活、音乐、头像…"/><span aria-hidden="true">⌕</span></span></label><div className="search-workspace"><section className="search-directory"><h2>{q?'相关页面':'快捷前往'}</h2><div className="search-shortcuts">{links.map(([path,name],index)=><a key={path} href={'#'+path}><small aria-hidden="true">{String(index+1).padStart(2,'0')}</small><span>{name}</span><span aria-hidden="true">↗</span></a>)}</div>{q&&!links.length&&<p className="muted">没有同名页面，看看内容搜索结果。</p>}</section><section className="search-content-results" aria-busy={busy}><h2>{q?'站内内容':'从一个词开始'}</h2>{!q&&<div className="search-invitation"><span aria-hidden="true">找</span><p>想起一个词，就从这里出发。<br/>那些记录，或许正在等你。</p></div>}{q&&<>{busy&&<p role="status" className="search-loading">正在搜索…</p>}{message&&<p role="status" className="notice">{message}<button onClick={retry}>重新搜索</button></p>}{results.map(item=><article className="site-search-result" key={item.key}><small>{item.type}</small><h3>{item.id?<button onClick={()=>openArticle(item.id)}>{item.title}</button>:<a href={'#'+item.path}>{item.title}</a>}</h3><p>{articleExcerpt(item.summary)}</p><span className="search-result-arrow" aria-hidden="true">↗</span></article>)}{!busy&&!message&&!results.length&&<div className="search-no-results"><span aria-hidden="true">…</span><p>没有找到匹配内容，换个关键词试试。</p></div>}</>}</section></div></section>;
}
