import { resolveMediaUrl } from './api';
import { articleDocument } from './articleDocument';
export function ArticleBody({ content }) {
  return <div className="article-body">{articleDocument(content).map((part,index)=>{
    if (part.type === 'image') return <figure className="reading-image" key={index}><img src={resolveMediaUrl(part.src)} alt={part.alt} loading="lazy" decoding="async" referrerPolicy="no-referrer"/>{part.alt&&<figcaption>{part.alt}</figcaption>}</figure>;
    if (part.type === 'heading') { const Heading = 'h' + (part.level + 1); return <Heading id={part.id} tabIndex={-1} key={index}>{part.text}</Heading>; }
    return <span key={index}>{part.text}</span>;
  })}</div>;
}
