import { request } from './request';
const origin = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
export async function api(path, { token = sessionStorage.getItem('blog-token'), ...options } = {}) {
  if (!import.meta.env.DEV && !origin) throw Error('网站尚未连接后端，请联系站长完成部署。');
  let visitor = localStorage.getItem('blog-visitor');
  if (!/^[a-f0-9]{64}$/.test(visitor || '')) { visitor = Array.from(crypto.getRandomValues(new Uint8Array(32)), value => value.toString(16).padStart(2, '0')).join(''); localStorage.setItem('blog-visitor', visitor); }
  const response = await request(origin + '/api' + path, {
    ...options,
    headers: { 'X-Visitor-Token': visitor, ...(localStorage.getItem('mowu-owner-device') ? { 'X-Owner-Device': localStorage.getItem('mowu-owner-device') } : {}), ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}), ...options.headers },
  });
  if (response.status === 204) return null;
  const data = await response.json().catch(() => { const write=!['GET','HEAD'].includes((options.method||'GET').toUpperCase());const error=Error(write?'服务器返回异常，提交结果尚未确认，请稍后检查；不要连续重复提交。':'服务器返回异常，请稍后重新连接。');error.code='INVALID_RESPONSE';error.resultUnknown=write;throw error; });
  if (!response.ok) { const temporary=response.status>=500,write=!['GET','HEAD'].includes((options.method||'GET').toUpperCase());const text=temporary?(write?(data.accountCreated?data.error:'服务暂不可用，提交结果尚未确认，请稍后检查；不要连续重复提交。'):'服务暂不可用，请稍后重新连接。'):(data.error||'请求失败');const error=Error(text); error.status=response.status;error.code=data.code;error.accountCreated=data.accountCreated===true;error.resultUnknown=![ 'GET','HEAD'].includes((options.method||'GET').toUpperCase())&&response.status>=500; throw error; }
  return data;
}

export const apiMediaUrl = path => origin + '/api' + path;
export const resolveMediaUrl = value => value?.startsWith('/api/content-media/') ? apiMediaUrl(value.slice(4)) : value;
