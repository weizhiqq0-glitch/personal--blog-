import {SunCycle} from './SunCycle';
import { Icon } from './Icon';


export function HomeHero({ stats, onBrowse }) {
return <><section className="hero-card journal-hero" aria-labelledby="journal-title">
<div className="hero-copy"><p className="eyebrow">MOWU / 星间手记 · PERSONAL JOURNAL</p><h1 id="journal-title">在平凡日子里，<br/>收集一点<span className="heading-accent">星光。</span></h1><div className="hero-note"><span className="hero-note-line" aria-hidden="true"/><p className="intro">生活、热爱与创造，都有自己的轨道。<br/>这里存放我的文字，也欢迎你的到来。</p></div><a className="primary-button" href="#articles" onClick={onBrowse}>开始阅读 <Icon name="arrow" size={18}/></a><span className="hero-footnote">记录此刻，也望向更远的地方。</span></div>
<figure className="cosmic-hero-scene" aria-label="哮天犬吞日与夜间黑洞"><SunCycle/></figure>
</section><section className="stats-row journal-colophon" aria-label="小站统计"><span className="colophon-heading">星光有迹</span><div><strong>{stats.articles}</strong><span>篇记录</span></div><div><strong>{stats.comments}</strong><span>次交流</span></div><div><strong>{stats.users}</strong><span>位站员</span></div><a href="#/about">认识这个小站 ↗</a></section></>;
}
