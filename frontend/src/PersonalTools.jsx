import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { clearDraft, draftEntries, entryStore, guestEntries, writeDraft } from './personalStorage';
import './PersonalTools.css';

const dateKey = date => [date.getFullYear(), String(date.getMonth()+1).padStart(2,'0'), String(date.getDate()).padStart(2,'0')].join('-');
const currency = cents => (cents / 100).toFixed(2);
function centsOf(amount) {
  if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(amount)) return 0;
  const [units, fraction = ''] = amount.split('.');
  const cents = Number(units) * 100 + Number(fraction.padEnd(2, '0'));
  return cents <= 100000000 ? cents : 0;
}
function emptyEntry(notes) {
  return { id: crypto.randomUUID(), revision: 0, ...(notes ? { title:'', body:'' } : { amount:'', direction:'expense', category:'', date:dateKey(new Date()), memo:'' }) };
}
const asDraft = (entry, notes) => notes ? entry : { ...entry, amount: currency(entry.cents) };

export function PersonalTools({ kind, user, token, onLogin }) {
  const fieldId = useId();
  const notes = kind === 'notes', title = notes ? '记事本' : '轻量记账', scope = user?.id || 'guest';
  const denied=user&&!user.needsContactVerification&&!user.permissions?.includes(notes?'personal.notes':'personal.ledger');
  const store = useMemo(() => entryStore(kind, user?.id, token), [kind, user?.id, token]);
  const [entries, setEntries] = useState(null), [guests, setGuests] = useState([]);
  const [draft, setDraft] = useState(null), [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState(''), [error, setError] = useState(''), [draftError, setDraftError] = useState('');
  const [conflict, setConflict] = useState(false), [attempt, setAttempt] = useState(0);
  const [month, setMonth] = useState(() => dateKey(new Date()).slice(0, 7));
  const lifetime = useRef(null), activeDraft = useRef(null), lock = useRef(false), localWrites = useRef(Promise.resolve());
  const [importHidden, setImportHidden] = useState(false);

  function choose(entry, changed = false) {
    activeDraft.current = entry;
    setDraft(entry); setDirty(changed); setError(''); setConflict(false); setStatus('');
  }
  useEffect(() => {
    const controller = new AbortController(), instance = {};
    lifetime.current = instance;
    async function read() {
      if ((token && !user) || user?.needsContactVerification || denied) return;
      try {
        const saved = await store.list(controller.signal);
        const recovered = await draftEntries(kind, scope).catch(() => { if (lifetime.current === instance) setDraftError('无法读取本机未同步草稿，请勿清除站点数据。'); return []; });
        const local = user ? await guestEntries(kind).catch(() => { if (lifetime.current === instance) setDraftError('无法读取游客记录，可稍后重试。'); return []; }) : [];
        if (lifetime.current !== instance) return;
        setEntries(saved); setGuests(local); setError('');
        if (!activeDraft.current && recovered.length) choose(recovered.sort((a,b) => b.draftAt-a.draftAt)[0], true);
      } catch (e) {
        if (lifetime.current === instance) setError(e.message);
      }
    }
    void read();
    return () => { lifetime.current = null; controller.abort(); };
  }, [store, kind, scope, user, token, attempt,denied]);

  useEffect(() => {
    if (!dirty) return;
    const warn = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function persist(entry, id = entry?.id) {
    const instance = lifetime.current;
    localWrites.current = localWrites.current.catch(() => {}).then(
      () => entry ? writeDraft(kind, scope, entry) : clearDraft(kind, scope, id)
    );
    void localWrites.current.then(() => { if (lifetime.current === instance) setDraftError(''); }, () => {
      if (lifetime.current === instance) setDraftError('无法保留本机草稿，请在离开前保存，或复制文字。');
    });
  }

  function change(fields) {
    const next = { ...activeDraft.current, ...fields, draftAt: Date.now() };
    activeDraft.current = next; setDraft(next); setDirty(true); setStatus('待保存');
    persist(next);
  }
  const ready = !!entries && !!draft && dirty && (notes || (!!centsOf(draft.amount) && !!draft.category.trim() && !!draft.date));

  async function save() {
    if (!ready || lock.current || conflict || !lifetime.current) return;
    lock.current = true;
    const instance = lifetime.current, candidate = activeDraft.current;
    setStatus('保存中…'); setError('');
    try {
      const saved = await store.save(notes ? candidate : { ...candidate, cents:centsOf(candidate.amount) });
      if (lifetime.current !== instance) return;
      setEntries(list => [saved, ...list.filter(item => item.id !== saved.id)]);
      if (activeDraft.current === candidate) {
        const next = asDraft(saved, notes);
        activeDraft.current = next; setDraft(next); setDirty(false); setStatus('已保存');
        persist(null, saved.id);
      } else {
        const next = { ...activeDraft.current, revision:saved.revision };
        activeDraft.current = next; setDraft(next); setStatus('待保存'); persist(next);
      }
    } catch (e) {
      if (lifetime.current === instance) { setError(e.message); setStatus(e.resultUnknown||['NETWORK_ERROR','TIMEOUT'].includes(e.code)?'结果未确认，草稿已保留':'保存失败'); setConflict(e.status === 409); }
    } finally {
      lock.current = false;
    }
  }
  useEffect(() => {
    if (!notes || !ready || error || conflict || status === '保存中…') return;
    const timer = setTimeout(() => { void save(); }, 450);
    return () => clearTimeout(timer);
  });

  async function remove() {
    if (!draft || lock.current || !window.confirm('确认删除这条记录？')) return;
    lock.current = true;
    const instance = lifetime.current, candidate = draft;
    setStatus('正在删除…'); setError('');
    try {
      if (candidate.revision) await store.remove(candidate);
      if (lifetime.current !== instance) return;
      persist(null, candidate.id); choose(null);
      setEntries(items => items.filter(row => row.id !== candidate.id));
      setStatus('已删除');
    } catch (e) {
      if (lifetime.current === instance) { setError(e.message); setStatus('删除失败'); setConflict(e.status === 409); }
    } finally { lock.current = false; }
  }

  async function reloadConflict() {
    const instance = lifetime.current;
    if (lock.current || !window.confirm('丢弃这条未同步的草稿并重新读取？')) return;
    lock.current = true;
    const candidate = activeDraft.current;
    setStatus('正在读取最新版本…');
    try {
      const saved = await store.list();
      if (lifetime.current !== instance) return;
      if (activeDraft.current !== candidate) { setError('读取期间草稿又有变化，请重新确认。'); setStatus('待保存'); return; }
      persist(null, draft.id);
      const latest = saved.find(item => item.id === draft.id);
      choose(latest ? asDraft(latest, notes) : null); setEntries(saved);
    } catch (e) {
      if (lifetime.current === instance) { setError(e.message); setStatus('读取失败'); }
    } finally { lock.current = false; }
  }

  async function importLocal() {
    if (lock.current || !window.confirm('将当前浏览器的记录复制到此账号？浏览器中的原记录会保留。')) return;
    lock.current = true;
    const instance = lifetime.current;
    setStatus('正在导入…'); setError('');
    try {
      const existing = new Set((await store.list()).map(row => row.id));
      for (const entry of guests) {
        if (lifetime.current !== instance) return;
        if (!existing.has(entry.id)) await store.save({ ...entry, revision:0 });
      }
      const list = await store.list();
      if (lifetime.current === instance) { setEntries(list); setStatus('已导入'); setImportHidden(true); }
    } catch (e) { if (lifetime.current === instance) { setError(e.message); setStatus('导入未完成，可重试'); } }
    finally { lock.current = false; }
  }
  function discard() {
    if (!window.confirm('丢弃这条未保存的草稿？')) return;
    persist(null, draft.id);
    const original = entries.find(item => item.id === draft.id);
    choose(original ? asDraft(original, notes) : null);
  }
  if (token && !user) return <section className="personal-tool"><h1>{title}</h1><p role="status">正在确认账号，请稍候…</p></section>;
  if (user?.needsContactVerification) return <section className="personal-tool"><h1>{title}</h1><p>验证邮箱后可使用账号同步。</p></section>;
  if (denied) return <section className="personal-tool"><h1>{title}</h1><p role="status">当前账号未获此工具权限，已有个人数据保持保留。</p></section>;
  const shown = entries?.filter(entry => notes || entry.date.startsWith(month + '-')) || [];
  const income = shown.reduce((total,row) => total + (row.direction==='income' ? row.cents : 0), 0);
  const expense = shown.reduce((total,row) => total + (row.direction==='expense' ? row.cents : 0), 0);
  const editorLocked = status === '正在删除…' || status === '正在读取最新版本…';
  const working = status === '保存中…' || status === '正在删除…' || status === '正在导入…' || status === '正在读取最新版本…';
  return <section className="personal-tool" aria-label={title}>
    <header><h1>{title}</h1><p>{user ? '保存在此账号，登录同一账号即可读取。未同步的编辑暂存于此浏览器。' : '记录仅保存在此浏览器。清除站点数据会移除它们。'} {!user && <button type="button" onClick={onLogin}>登录同步</button>}</p></header>
    {!!guests.length && !importHidden && <div className="paper-card personal-import"><p>此浏览器有 {guests.length} 条游客记录。</p><button onClick={importLocal} disabled={working || dirty}>导入到此账号</button><button onClick={() => setImportHidden(true)}>暂不导入</button></div>}
    {error && <p role="alert" className="notice error">{error} {!entries && <button onClick={() => setAttempt(value=>value+1)}>重试读取</button>}</p>}
    {draftError && <p role="alert" className="notice error">{draftError}</p>}
    {entries && <>
      {!notes && <div className="personal-month"><label>月份<input type="month" value={month} onChange={e=>setMonth(e.target.value)} /></label><dl><div><dt>收入</dt><dd>¥{currency(income)}</dd></div><div><dt>支出</dt><dd>¥{currency(expense)}</dd></div><div><dt>结余</dt><dd>¥{currency(income-expense)}</dd></div></dl></div>}
      <div className="personal-grid">
        <aside className="paper-card personal-list"><button disabled={dirty || working} onClick={() => choose(emptyEntry(notes))}>{notes ? '新建笔记' : '新建账目'}</button>
          {shown.length ? <ul>{shown.map(entry => <li key={entry.id}><button disabled={dirty || working} aria-current={draft?.id===entry.id ? 'true' : undefined} onClick={()=>choose(asDraft(entry,notes))}>{notes ? entry.title.trim() || '未命名笔记' : entry.date + ' · ' + entry.category + ' · ' + (entry.direction==='income' ? '+' : '−') + '¥' + currency(entry.cents)}</button></li>)}</ul> : <p>{notes?'还没有笔记。':'这个月还没有账目。'}</p>}
        </aside>
        <section className="paper-card personal-editor" aria-label={notes?'笔记编辑':'账目编辑'}>
          {draft ? <form onSubmit={event=>{event.preventDefault();void save();}}>
            {notes ? <><label htmlFor={fieldId+"-title"}>标题</label><input id={fieldId+"-title"} value={draft.title} maxLength={120} disabled={editorLocked} onChange={e=>change({title:e.target.value})}/><label htmlFor={fieldId+"-body"}>正文</label><textarea id={fieldId+"-body"} value={draft.body} maxLength={20000} rows={12} disabled={editorLocked} onChange={e=>change({body:e.target.value})}/></> :
              <><label>金额（元）<input inputMode="decimal" disabled={editorLocked} value={draft.amount} onChange={e=>change({amount:e.target.value})} required /></label><label>收支<select disabled={editorLocked} value={draft.direction} onChange={e=>change({direction:e.target.value})}><option value="expense">支出</option><option value="income">收入</option></select></label><label>分类<input value={draft.category} disabled={editorLocked} required maxLength={40} onChange={e=>change({category:e.target.value})}/></label><label>日期<input type="date" value={draft.date} disabled={editorLocked} required onChange={e=>change({date:e.target.value})}/></label><label>备注<textarea value={draft.memo} disabled={editorLocked} rows={3} maxLength={240} onChange={e=>change({memo:e.target.value})}/></label></>}
            <div className="actions"><button type="submit" disabled={!ready || working || conflict}>{error ? '重试保存' : '保存'}</button>{dirty && <button type="button" onClick={discard} disabled={working}>丢弃未保存修改</button>}<button type="button" className="danger" disabled={working} onClick={remove}>删除</button>{conflict && <button type="button" onClick={reloadConflict}>读取最新版本</button>}</div>
          </form> : <p>{notes ? '选择或新建一篇笔记。' : '选择一条账目，或记录一笔收支。'}</p>}
          {status && <p role="status">{status}</p>}
        </section>
      </div>
    </>}
    {!entries && !error && <p role="status">正在读取记录…</p>}
  </section>;
}
