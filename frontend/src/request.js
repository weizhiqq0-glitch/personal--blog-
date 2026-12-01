// Retry reads only: repeating a registration or email request can cause side effects.
export async function request(url, options = {}, fetcher = fetch) {
  const readOnly = ['GET', 'HEAD'].includes((options.method || 'GET').toUpperCase());
  for (let attempt = 0; attempt < (readOnly ? 2 : 1); attempt++) {
    const controller = new AbortController();
    let timedOut = false;
    const cancel = () => controller.abort(options.signal.reason);
    if (options.signal?.aborted) cancel();
    else options.signal?.addEventListener('abort', cancel, { once: true });
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, readOnly ? 12000 : 30000);
    try {
      controller.signal.throwIfAborted();
      const response=await fetcher(url,{...options,signal:controller.signal});
      if(readOnly&&attempt===0&&[502,503,504].includes(response.status)){
        await response.body?.cancel();
        await new Promise((resolve,reject)=>{const abort=()=>{clearTimeout(delay);reject(options.signal.reason);};const delay=setTimeout(()=>{options.signal?.removeEventListener('abort',abort);resolve();},250);if(options.signal?.aborted)abort();else options.signal?.addEventListener('abort',abort,{once:true});});
        continue;
      }
      return response;
    } catch (cause) {
      if (options.signal?.aborted) {
        const error = new Error('请求已取消', { cause });
        error.name = 'AbortError';
        error.code = 'ABORTED';
        throw error;
      }
      if (readOnly && attempt === 0 && !options.signal?.aborted) continue;
      const message = timedOut
        ? (readOnly ? '请求超时，请点击重试。' : '请求超时，未能确认服务器处理结果，请勿连续提交。')
        : readOnly
        ? '连接后端失败，请检查网络和后端服务是否运行，然后点击重新连接；若持续失败，请联系站主检查后端访问地址。'
        : '未能确认服务器处理结果，请勿连续提交。验证码请先检查邮箱；注册请先尝试登录，仍失败再重新连接。';
      const error = new Error(message, { cause });
      error.code = timedOut ? 'TIMEOUT' : 'NETWORK_ERROR';
      throw error;
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', cancel);
    }
  }
}
