import { useEffect, useRef, useState } from 'react';
import { ImagePicker } from './ImagePicker';
import { resizeImage } from './resizeImage';
import './SiteSearch.css';

export function WallpaperSettings({ wallpaper,user }) {
  const can=k=>user?.role==='owner'||user?.permissions?.includes(k);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [kind, setKind] = useState('image');
  const [url, setUrl] = useState('');
  const [draft, setDraft] = useState(null);
  const pending = useRef(null), lifecycle = useRef(null);
  const read = wallpaper.read || { known: !!wallpaper.value, loading: false, error: '', saving: false };
  const ready = read.known && !read.loading && !read.error && !read.saving;
  useEffect(() => {
    lifecycle.current = {};
    return () => { lifecycle.current = null; pending.current = null; };
  }, []);
  async function run(action) {
    if (pending.current || !lifecycle.current) return;
    const task = { mounted: lifecycle.current }; pending.current = task;
    const current = () => lifecycle.current === task.mounted && pending.current === task;
    setBusy(true); setMessage('');
    try { await action(current); } catch (e) { if (current()) setMessage(e.message); }
    finally { if (current()) { pending.current = null; setBusy(false); } }
  }
  function select(file) {
    if (!file) return;
    return run(async current => {
      const image = await resizeImage(file, { maxDimension: 1920, quality: .82 });
      if (!current()) return;
      setDraft({ body: { image }, source: image, kind: 'image', name: file.name });
      setMessage('图片仅在本机预览，确认发布后才会更改全站背景');
    });
  }
  function previewUrl(event) {
    event.preventDefault(); if (pending.current) return;
    let parsed;
    try { parsed = new URL(url); } catch { setMessage('请填写有效的 HTTPS 图片或视频直链'); return; }
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.href.length > 2000) { setMessage('请填写不含账号密码的有效 HTTPS 直链'); return; }
    setDraft({ body: { kind, url: parsed.href }, source: parsed.href, kind, name: parsed.href });
    setMessage('直链仅供预览；请核对内容后确认发布。预览会向素材地址发起加载请求。');
  }
  function publish() {
    if (pending.current || !draft) return;
    if (!ready) { setMessage('请先刷新并确认已发布背景配置，再执行发布或恢复。'); return; }
    const candidate = draft;
    if (!window.confirm('确认发布全站背景\n素材：' + candidate.name + '\n类型：' + (candidate.kind === 'video' ? '动态视频' : '图片') + '\n将替换当前全站背景，所有访客刷新后均可看到；仅发布本次预览的素材。\n确认发布？')) return;
    const body = { ...candidate.body };
    return run(async current => { await wallpaper.save(body); if (current()) { setDraft(null); setMessage('全站背景已发布，其他访客刷新网页后即可看到'); } });
  }
  function reset() {
    if (pending.current || !wallpaper.source) return;
    if (!ready) { setMessage('请先刷新并确认已发布背景配置，再执行发布或恢复。'); return; }
    if (!window.confirm('高风险操作：恢复默认背景\n将移除当前已发布的全站自定义背景，所有访客刷新后恢复默认外观；不会删除文章、头像或媒体库存。\n未发布预览也会清除。确认恢复？')) return;
    return run(async current => { await wallpaper.save(null); if (current()) { setDraft(null); setMessage('已恢复全站默认背景'); } });
  }
  return <section className="settings-page admin-appearance">
    <div className="admin-section-heading"><div><p className="admin-eyebrow">外观管理 / 全站背景</p><h2>全站背景</h2><p className="muted">由站主和有权限的管理员统一设置，所有访客看到同一背景。选择素材只会预览，确认后才发布。</p></div></div>
    {message && <p className="notice" role="status">{message}</p>}
    <div className="admin-appearance-grid"><section className="admin-appearance-source" aria-label="选择背景素材"><p className="admin-eyebrow">01 / 选择素材</p><h3>从图片开始，或使用直链</h3>
      <ImagePicker label="上传背景图片（仅预览）" onSelect={select} disabled={busy} /><p className="muted">选择10MB以内图片，自动压缩后在本机预览，确认发布才保存到本站。背景图片为公开内容。</p>
      <form onSubmit={previewUrl} className="admin-background-url"><label>直链类型<select value={kind} disabled={busy} onChange={e => setKind(e.target.value)}><option value="image">图片</option><option value="video">动态视频</option></select></label><label>HTTPS 图片或视频直链<input type="url" value={url} disabled={busy} onChange={e => setUrl(e.target.value)} required maxLength={2000} placeholder="https://…" /></label><p className="muted">视频使用可公开播放的 MP4/WebM 直链。请使用有权公开的素材，链接不要包含私密密钥。</p><button disabled={busy}>预览直链背景</button></form>
      <p className="muted admin-source-note">Wallpaper Engine 的图片可以上传；视频素材可托管后填写直链。Steam 创意工坊链接、场景包无法直接运行。</p>
    </section><div className="admin-appearance-states">
      <section className="admin-background-candidate" aria-label="待发布背景"><p className="admin-eyebrow">02 / 本机预览</p><h3>待发布预览</h3>
        {draft ? <><p className="admin-preview-name">{draft.name}</p><p className="muted">尚未更改全站背景；修改直链输入后，需重新预览才会更新待发布素材。</p><div className="background-preview">{draft.kind === 'video' ? <video key={draft.source} src={draft.source} controls muted preload="metadata" /> : <img src={draft.source} alt="待发布背景预览" />}</div><div className="actions"><button className="primary-button" disabled={!can('appearance.edit')||busy||!ready} onClick={publish}>确认发布背景</button><button disabled={busy} onClick={() => { setDraft(null); setMessage('已取消预览，全站背景未改变'); }}>取消预览</button></div></> : <p className="empty">尚无待发布素材。选择图片或预览直链后，可在这里核对并确认发布。</p>}
      </section>
      <section className="admin-background-current" aria-label="已发布背景"><p className="admin-eyebrow">03 / 当前已发布配置</p><h3>已发布背景</h3>
        {read.loading && <p role="status">{read.known ? '正在刷新背景配置，预览为上次成功结果…' : '尚未取得背景配置，正在读取…'}</p>}
        {read.error && <p className="notice error" role="status">{read.known ? '背景配置更新失败，预览为上次成功结果，可能未更新。' : '尚未取得背景配置，读取失败，无法确认已发布状态。'}{read.error}</p>}
        {!ready && <p className="muted">请先刷新确认配置；可以继续本机预览或取消，暂不能发布或恢复默认。</p>}
        {wallpaper.retry && <button disabled={read.loading || read.saving || busy} onClick={wallpaper.retry}>{read.error ? '重试读取' : '刷新配置'}</button>}
        {wallpaper.source ? <><p>{ready ? '当前背景：' : '上次成功读取的背景：'}{wallpaper.value.kind === 'video' ? '动态视频' : '图片'}</p><div className="background-preview">{wallpaper.value.kind === 'video' ? <video src={wallpaper.source} controls muted preload="metadata" /> : <img src={wallpaper.source} alt="当前全站背景预览" />}</div></> : <>{wallpaper.value ? <p className="empty">{ready ? '当前未设置自定义背景，使用全站默认外观。' : '上次成功读取时未设置自定义背景，当前配置待确认。'}</p> : !read.loading && !read.error && <p className="empty" role="status">尚未取得背景配置，暂不能确认已发布状态。</p>}</>}
        <p className="muted">恢复默认将移除已发布的自定义背景，并清除未发布预览；不会删除其他图片资源。</p><button className="danger" disabled={busy || !ready || !wallpaper.source||!can('appearance.reset')} onClick={reset}>恢复默认背景</button>
      </section>
    </div></div>
  </section>;
}
