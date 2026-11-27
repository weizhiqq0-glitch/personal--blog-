const { inflateSync } = require('node:zlib');

// Inspect size/type/containers before bounded decode. Serialize codec work so
// concurrent uploads cannot allocate several decoded pixel buffers at once.
let pending = 0, tail = Promise.resolve();
async function validateImageData(value, { avatar = false } = {}) {
  const { inspectImage, UPLOAD_LIMITS, AVATAR_LIMITS, ImageValidationError } = await import('../shared/image-validation.mjs');
  const maxBytes = (avatar ? 96 : 512) * 1024;
  if (typeof value !== 'string') throw new ImageValidationError('请选择要上传的图片');
  if (value.length > Math.ceil(maxBytes / 3) * 4 + 32) throw new ImageValidationError(`图片文件过大，上传上限为${avatar ? 96 : 512}KB`, 'IMAGE_SIZE');
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) throw new ImageValidationError('图片数据或格式不正确，请使用 PNG、JPEG 或 WebP');
  const bytes = Buffer.from(match[2], 'base64');
  if (!bytes.length || bytes.length > maxBytes) throw new ImageValidationError(`图片文件过大或为空，上传上限为${avatar ? 96 : 512}KB`, 'IMAGE_SIZE');
  if (bytes.toString('base64') !== match[2]) throw new ImageValidationError('图片 Base64 数据不完整或编码不正确');
  const metadata = inspectImage(bytes, avatar ? AVATAR_LIMITS : UPLOAD_LIMITS);
  if (metadata.mime !== match[1] || (avatar && metadata.mime !== 'image/png')) throw new ImageValidationError(avatar ? '头像须为静态 PNG，请重新选择图片' : '图片声明的类型与文件实际内容不一致');
  if (metadata.png) {
    const { data, rows, rawSize } = metadata.png;
    try {
      const compressed = Buffer.concat(data);
      const result = inflateSync(compressed, { maxOutputLength: rawSize, info: true });
      if (result.buffer.length !== rawSize || result.engine.bytesWritten !== compressed.length) throw Error('PNG data length');
      let at = 0;
      for (const row of rows) for (let n = 0; n < row.count; n++, at += row.size) if (result.buffer[at] > 4) throw Error('PNG row filter');
    } catch { throw new ImageValidationError('PNG 图片压缩数据已损坏或与声明尺寸不符，请重新选择图片'); }
  } else {
    if (pending >= 3) {
      const error = new ImageValidationError('图片校验繁忙，请稍后重试', 'IMAGE_BUSY'); error.status = 429; throw error;
    }
    pending++;
    const previous = tail;
    let release;
    tail = new Promise(resolve => { release = resolve; });
    try {
      await previous;
      const { decodeImage } = await import('./image-codecs.mjs');
      const decoded = await decodeImage(bytes, metadata.mime);
      if (decoded.width !== metadata.width || decoded.height !== metadata.height || decoded.data.length !== metadata.width * metadata.height * 4) throw Error('Image dimensions');
    } catch { throw new ImageValidationError('图片压缩数据已损坏或无法完整解码，请重新选择图片'); }
    finally { pending--; release(); }
  }
  return { bytes, mime: metadata.mime, payload: bytes.toString('base64'), width: metadata.width, height: metadata.height };
}
module.exports = { validateImageData };
