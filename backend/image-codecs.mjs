import decodeJpeg, { init as initJpeg } from '@jsquash/jpeg/decode.js';
import decodeWebp, { init as initWebp } from '@jsquash/webp/decode.js';

// Only the two small Squoosh decoders are used, never their encoders. Workers
// receive precompiled modules; local Node reads the same installed WASM files.
let supplied = {};
let warned = false;
const ready = new Map();
export function configureImageCodecs(modules) { supplied = modules; }
export async function decodeImage(bytes, mime) {
  const jpeg = mime === 'image/jpeg', key = jpeg ? 'jpeg' : 'webp';
  if (!ready.has(key)) ready.set(key, (async () => {
    let module = supplied[key];
    if (!module) {
      const { readFile } = await import('node:fs/promises');
      const path = jpeg ? '@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm' : '@jsquash/webp/codec/dec/webp_dec.wasm';
      module = await WebAssembly.compile(await readFile(new URL(import.meta.resolve(path))));
    }
    await (jpeg ? initJpeg : initWebp)(module, { printErr() { warned = true; } });
  })().catch(error => { ready.delete(key); throw error; }));
  await ready.get(key);
  warned = false;
  // Validate stored pixels against SOF dimensions; EXIF rotation is display metadata.
  const result = await (jpeg ? decodeJpeg(bytes, { preserveOrientation: false }) : decodeWebp(bytes));
  // libjpeg can recover partial images; a recovery warning is a failed upload,
  // not evidence that the original compressed stream was complete.
  if (warned) throw Error('Image decoder reported damaged data');
  return result;
}
