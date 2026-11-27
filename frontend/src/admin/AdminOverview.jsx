import { useEffect, useState } from 'react';
import { api } from '../api';

export function AdminOverview() {
  const [stats, setStats] = useState(null); const [error, setError] = useState('');
  useEffect(() => { api('/stats').then(setStats).catch(e => setError(e.message)); }, []);
  return <><div className="admin-overview-heading"><p className="admin-eyebrow">MOWU / 工作台</p><h2>站点概览<span aria-hidden="true">。</span></h2><p className="muted">在这里管理小站的内容、成员与服务状态。</p></div>{error && <p className="notice error">{error}</p>}<div className="admin-metrics">{[['文章', stats?.articles], ['评论', stats?.comments], ['账号', stats?.users]].map(([label, value], index) => <div key={label}><span className="admin-metric-index" aria-hidden="true">0{index + 1}</span><span>{label}</span><strong>{value ?? '—'}</strong></div>)}</div><section className="admin-welcome"><p className="admin-eyebrow">阅读在前台，管理在这里</p><h3>前台与后台，<br />各司其职。</h3><div><p>博客前台用于阅读和交流；这里用于管理。所有修改通过独立后端校验权限后写入数据库。</p><a href="#/">返回 mowu的小站 →</a></div></section></>;
}
