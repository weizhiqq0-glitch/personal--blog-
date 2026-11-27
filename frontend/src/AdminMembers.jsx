import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import { Avatar } from './Avatar';
const roles = { owner: '站主', admin: '管理员', user: '用户' };

export function AdminMembers() {
  const [result, setResult] = useState(null);
  const [page, setPage] = useState(1);
  const [state, setState] = useState({ page: 1, loading: true, error: '' });
  const refresh = useRef(null);
  useEffect(() => {
    const lifecycle = { active: true, pending: null };
    function load() {
      if (!lifecycle.active || document.hidden || lifecycle.pending) return;
      const controller = new AbortController(); lifecycle.pending = controller;
      const current = () => lifecycle.active && lifecycle.pending === controller && !controller.signal.aborted;
      setState({ page, loading: true, error: '' });
      api('/management/members?page=' + page, { signal: controller.signal }).then(value => {
        if (current()) { setResult({ ...value, page }); setState({ page, loading: false, error: '' }); }
      }).catch(error => {
        if (current()) setState({ page, loading: false, error: error.message });
      }).finally(() => { if (lifecycle.pending === controller) lifecycle.pending = null; });
    }
    function visibility() {
      if (document.hidden) { lifecycle.pending?.abort(); lifecycle.pending = null; setState(value => ({ ...value, loading: false })); }
      else load();
    }
    refresh.current = load;
    load(); const timer = setInterval(load, 30000);
    document.addEventListener('visibilitychange', visibility);
    return () => { lifecycle.active = false; lifecycle.pending?.abort(); lifecycle.pending = null; refresh.current = null; clearInterval(timer); document.removeEventListener('visibilitychange', visibility); };
  }, [page]);
  const loading = state.page !== page || state.loading;
  const error = state.page === page ? state.error : '';
  const current = result?.page === page ? result : null;
  return <><div className="admin-section-heading"><div><p className="admin-eyebrow">用户与权限 / 成员</p><h2>成员列表</h2></div><button disabled={loading} onClick={() => refresh.current?.()}>刷新状态</button></div><p className="muted">最近2分钟内，已登录账号的网页处于前台并成功报告活动时显示在线。每30秒刷新；关闭或切到后台后，最多约2分30秒转为离线。退出登录后下次刷新转为离线。</p>
    {error && <p className="notice error" role="alert">状态更新失败，请刷新重试；下方不显示过期的在线判断。{error}</p>}
    {loading && <p role="status">正在加载成员…</p>}{current?.members.length === 0 && !loading && !error && <p className="empty">暂无成员。</p>}{current && <div className="admin-table-wrap" role="region" aria-label="成员列表，可左右滚动" tabIndex={0}><table><caption className="admin-table-hint">窄屏可左右滑动查看全部字段；聚焦表格区域后，可用方向键横向滚动。</caption><thead><tr><th>成员</th><th>身份</th><th>在线状态</th><th>最近活动</th></tr></thead><tbody>{current.members.map(member => <tr key={member.id}><td><span className="admin-member-name"><Avatar id={member.id} name={member.username} />{member.username}</span></td><td>{roles[member.role]}</td><td><span className={'presence-badge ' + (member.online && !error ? 'online' : '')}>{member.banned ? '已封禁' : error ? '待更新' : member.online ? '在线' : '离线'}</span></td><td>{member.lastActive ? new Date(member.lastActive).toLocaleString('zh-CN') : '暂无活动记录'}</td></tr>)}</tbody></table></div>}
    <div className="actions admin-members-pagination"><button disabled={page <= 1} onClick={() => setPage(value => value - 1)}>上一页</button><span>第 {page} 页</span><button disabled={!current?.hasMore} onClick={() => setPage(value => value + 1)}>下一页</button></div>
  </>;
}
