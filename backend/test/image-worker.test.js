const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const { build } = require('esbuild');
const { Miniflare, convertV4MiniflareOptions } = require('miniflare');
const { png, jpeg, webp, dataUrl, makePng } = require('./image-fixtures');

test('Workers隔离运行时：预编译WASM解码及有界PNG解压可用', async () => {
  const root = path.resolve(__dirname, '..');
  const result = await build({
    absWorkingDir: root,
    entryPoints: ['./test/image-validation-worker.mjs'],
    tsconfig: path.join(root, 'tsconfig.worker.json'),
    bundle: true, write: false, format: 'esm', platform: 'browser', external: ['node:*'],
    // Wrangler supplies Node builtin shims in production; the focused esbuild
    // harness imports the sole CommonJS builtin used by this validator directly.
    banner: { js: `import {inflateSync as __inflateSync} from 'node:zlib'; const require = name => {if(name==='node:zlib')return {inflateSync:__inflateSync};throw Error('Unexpected builtin '+name);};` },
    plugins: [{ name: 'test-wasm', setup(builder) {
      builder.onResolve({ filter: /\.wasm$/ }, args => ({ path: './' + (args.path.includes('mozjpeg') ? 'jpeg.wasm' : 'webp.wasm'), external: true }));
    } }],
  });
  const moduleRoot = path.join(root, 'test', 'virtual-image-worker');
  const mf = new Miniflare(convertV4MiniflareOptions({ modulesRoot: moduleRoot, compatibilityDate: '2026-11-01', compatibilityFlags: ['nodejs_compat'], modules: [
    { type: 'ESModule', path: path.join(moduleRoot, 'main.mjs'), contents: result.outputFiles[0].text },
    { type: 'CompiledWasm', path: path.join(moduleRoot, 'jpeg.wasm'), contents: await fs.readFile(require.resolve('@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm')) },
    { type: 'CompiledWasm', path: path.join(moduleRoot, 'webp.wasm'), contents: await fs.readFile(require.resolve('@jsquash/webp/codec/dec/webp_dec.wasm')) },
  ] }));
  try {
    for (const [bytes, mime] of [[png, 'image/png'], [jpeg, 'image/jpeg'], [webp, 'image/webp']]) {
      const response = await mf.dispatchFetch('https://image-test.invalid', { method: 'POST', body: JSON.stringify(dataUrl(bytes, mime)) });
      assert.equal(response.status, 200); assert.equal((await response.json()).mime, mime);
    }
    for (const image of [dataUrl(png.subarray(0, 8)), dataUrl(makePng({ compressed: Buffer.from([1, 2, 3]) }))]) {
      const response = await mf.dispatchFetch('https://image-test.invalid', { method: 'POST', body: JSON.stringify(image) });
      assert.equal(response.status, 400); assert.ok((await response.json()).error);
    }
  } finally { await mf.dispose(); }
});
