import { useEffect, useRef, useState } from 'react';
import { api } from './api';

export function useArticleReader({ token, home, setModuleError, run, refresh, setMessage, onClose }) {
  const [articleId, setArticleId] = useState(null);
  const [articleAttempt, setArticleAttempt] = useState(0);
  const [articleLoading, setArticleLoading] = useState(false);
  const [detail, setDetail] = useState(null);
  const [comments, setComments] = useState([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentsAttempt, setCommentsAttempt] = useState(0);
  const [comment, setComment] = useState('');
  const articleSelection = useRef(null);
  const commentSubmission=useRef(null);
  const panel = useRef(null);
  const detailId = detail?.id;
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    // Reset the request view when the selected article, route or identity changes.
    // oxlint-disable-next-line react/set-state-in-effect
    setDetail(null); setModuleError('article', ''); setArticleLoading(!!articleId && home);
    if (articleId && home) api('/articles/' + articleId, { token, signal: controller.signal })
      .then(article => { if (active) { setDetail(article); setModuleError('article', ''); } })
      .catch(e => { if (active) setModuleError('article', e.message); })
      .finally(() => { if (active) setArticleLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [articleId, articleAttempt, token, home, setModuleError]);
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    // Comments have an independent request lifecycle, including identity changes.
    // oxlint-disable-next-line react/set-state-in-effect
    setComments([]); setModuleError('comments', ''); setModuleError('commentAction', ''); setCommentsLoading(!!detailId && home);
    if (detailId && home) api('/articles/' + detailId + '/comments', { token, signal: controller.signal })
      .then(list => { if (active) { setComments(list); setModuleError('comments', ''); } })
      .catch(e => { if (active) setModuleError('comments', e.message); })
      .finally(() => { if (active) setCommentsLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [detailId, token, home, commentsAttempt, setModuleError]);
  useEffect(() => { if (detailId) panel.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [detailId]);

  function closePanels() { articleSelection.current = null; setArticleId(null); setDetail(null); onClose(); setComment(''); }
  function openArticle(id) {
    window.location.hash = '/'; closePanels(); articleSelection.current = id; setArticleId(id); setArticleAttempt(value => value + 1);
  }
  function postComment(event) {
    event.preventDefault();
    const id = detail.id;
    if(!commentSubmission.current||commentSubmission.current.id!==id||commentSubmission.current.content!==comment)commentSubmission.current={id,content:comment,key:crypto.randomUUID()};
    const clientRequestId=commentSubmission.current.key;
    const active = () => articleSelection.current === id;
    run(async () => {
      await api('/articles/' + id + '/comments', { token, method: 'POST', body: JSON.stringify({ content: comment,clientRequestId }) });
      if (active()) { commentSubmission.current=null;setComment(''); setCommentsAttempt(value => value + 1); setMessage('评论已发表'); }
      await refresh();
    }, 'commentAction', active);
  }
  function removeComment(id) {
    if (!window.confirm('确定删除这条评论吗？')) return;
    const selected = detail.id;
    const active = () => articleSelection.current === selected;
    run(async () => { await api('/comments/' + id, { token, method: 'DELETE' }); if (active()) setCommentsAttempt(value => value + 1); await refresh(); }, 'commentAction', active);
  }
  return { detail, articleLoading, comments, commentsLoading, comment, setComment, panel, closePanels, openArticle, postComment, removeComment,
    retryArticle: () => setArticleAttempt(value => value + 1),
    retryComments: () => setCommentsAttempt(value => value + 1),
  };
}
