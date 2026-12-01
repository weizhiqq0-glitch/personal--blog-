import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { setImmediate } from 'node:timers/promises';
import { request } from '../src/request.js';
test('read retries once after network failure', async () => {
  let calls = 0;
  const expected = new Response('{}');
  const actual = await request('https://example.test/api/auth/options', {}, async () => { if (++calls === 1) throw new TypeError('network'); return expected; });
  assert.equal(actual, expected); assert.equal(calls, 2);
});

test('a failed connection reports NETWORK_ERROR rather than claiming a timeout', async () => {
  let calls = 0;
  await assert.rejects(request('/api/articles', {}, async () => { calls++; throw new TypeError('Failed to fetch'); }),
    error => error.code === 'NETWORK_ERROR' && error.message.includes('后端服务是否运行') && !error.message.includes('超时'));
  assert.equal(calls, 2);
});
test('registration and mail requests are never replayed automatically', async () => {
  let calls = 0;
  await assert.rejects(request('https://example.test/api/auth/register', { method: 'POST' }, async () => { calls++; throw new TypeError('network'); }), error => error.code === 'NETWORK_ERROR');
  assert.equal(calls, 1);
});
test('application errors are not retried', async () => {
  let calls = 0;
  const response = await request('https://example.test/api/auth/options', {}, async () => { calls++; return new Response('{}', { status: 429 }); });
  assert.equal(calls, 1); assert.equal(response.status, 429);
});

test('an already cancelled request never fetches or retries', async () => {
  const controller = new AbortController();
  controller.abort('navigation');
  let calls = 0;
  await assert.rejects(request('/api/search', { signal: controller.signal }, async () => { calls++; }),
    error => error.code === 'ABORTED' && error.name === 'AbortError');
  assert.equal(calls, 0);
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
});

test('external cancellation interrupts the fetch without retry and removes its listener', async () => {
  const controller = new AbortController();
  let calls = 0;
  const pending = request('/api/search', { signal: controller.signal }, (_, { signal }) => {
    calls++;
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
  });
  const checked = assert.rejects(pending, error => error.code === 'ABORTED');
  assert.equal(getEventListeners(controller.signal, 'abort').length, 1);
  controller.abort();
  await checked;
  assert.equal(calls, 1);
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
});

for (const method of ['GET', 'POST']) test(method + ' still times out with an external signal', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const controller = new AbortController();
  const signals = [];
  const pending = request('/api/test', { method, signal: controller.signal }, (_, { signal }) => {
    signals.push(signal);
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
  });
  const checked = assert.rejects(pending, error => error.code === 'TIMEOUT' && error.message.includes('超时'));
  t.mock.timers.tick(method === 'GET' ? 12000 : 30000);
  await setImmediate();
  if (method === 'GET') t.mock.timers.tick(12000);
  await checked;
  assert.equal(signals.length, method === 'GET' ? 2 : 1);
  assert.ok(signals.every(signal => signal.aborted));
  assert.equal(controller.signal.aborted, false);
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
});

test('success clears both timeout and external listener', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const controller = new AbortController();
  let internal;
  await request('/api/test', { signal: controller.signal }, async (_, { signal }) => { internal = signal; return new Response('{}'); });
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
  t.mock.timers.tick(60000);
  assert.equal(internal.aborted, false);
});

test('retry failures do not retain external listeners', async () => {
  const controller = new AbortController();
  let calls = 0;
  await assert.rejects(request('/api/test', { signal: controller.signal }, async () => {
    calls++;
    assert.equal(getEventListeners(controller.signal, 'abort').length, 1);
    throw new TypeError('network');
  }), error => error.code === 'NETWORK_ERROR');
  assert.equal(calls, 2);
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
});

test('temporary read 503 uses one bounded retry; writes are not replayed', async () => {
 let reads=0,writes=0;const start=Date.now();
 const r=await request('/api/auth/me',{},async()=>new Response('{}',{status:++reads===1?503:200}));assert.equal(r.status,200);assert.equal(reads,2);assert.ok(Date.now()-start>=200);
 const w=await request('/api/auth/register',{method:'POST'},async()=>{writes++;return new Response('{}',{status:503});});assert.equal(w.status,503);assert.equal(writes,1);
});
test('abort during service retry backoff prevents another read',async()=>{const controller=new AbortController();let calls=0;const pending=request('/api/auth/me',{signal:controller.signal},async()=>{calls++;setTimeout(()=>controller.abort(),10);return new Response('{}',{status:503});});await assert.rejects(pending,e=>e.code==='ABORTED');assert.equal(calls,1);});
