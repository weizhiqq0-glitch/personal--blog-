// Shared, allocation-bounded container inspection. No image decoding happens here.
export const SOURCE_LIMITS = Object.freeze({ maxDimension: 8192, maxPixels: 16 * 1024 * 1024 });
export const UPLOAD_LIMITS = Object.freeze({ maxDimension: 4096, maxPixels: 4 * 1024 * 1024, staticOnly: true });
export const AVATAR_LIMITS = Object.freeze({ maxDimension: 256, maxPixels: 256 * 256, staticOnly: true });
export class ImageValidationError extends Error {
  constructor(message, code = 'INVALID_IMAGE') { super(message); this.name = 'ImageValidationError'; this.code = code; }
}
const invalid = () => { throw new ImageValidationError('图片文件结构不完整或已损坏，请重新选择图片'); };
const unsupported = () => { throw new ImageValidationError('图片格式不受支持，请使用 PNG、JPEG 或 WebP'); };
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
export function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function bounds(width, height, limits) {
  if (!width || !height) invalid();
  if (width > limits.maxDimension || height > limits.maxDimension || width * height > limits.maxPixels)
    throw new ImageValidationError(`图片分辨率过大：单边不能超过${limits.maxDimension}像素，总像素不能超过${limits.maxPixels}，请先缩小图片`, 'IMAGE_DIMENSIONS');
}
export function inspectImage(input, options = {}) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const limits = { ...SOURCE_LIMITS, ...options };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (at, size) => String.fromCharCode(...bytes.subarray(at, at + size));
  const u24 = at => bytes[at] + bytes[at + 1] * 256 + bytes[at + 2] * 65536;
  const checked = (width, height) => bounds(width, height, limits);
  const animated = () => { if (limits.staticOnly) throw new ImageValidationError('上传文件须为静态图片，请先通过图片选择器转换，动态背景请使用视频直链'); };
  if (bytes.length >= 8 && ascii(0, 8) === '\x89PNG\r\n\x1a\n') {
    let offset = 8, width, height, depth, color, interlace, dataSeen = false, dataEnded = false, palette = false, animationFrames = 0, frameCount = 0, sequence = 0;
    const data = [];
    while (offset + 12 <= bytes.length) {
      const length = view.getUint32(offset), type = ascii(offset + 4, 4), start = offset + 8, end = start + length;
      if (length > 0x7fffffff || end + 4 > bytes.length || !/^[A-Za-z]{2}[A-Z][A-Za-z]$/.test(type)) invalid();
      if (crc32(bytes.subarray(offset + 4, end)) !== view.getUint32(end)) invalid();
      if (offset === 8) {
        if (type !== 'IHDR' || length !== 13) invalid();
        width = view.getUint32(start); height = view.getUint32(start + 4); checked(width, height);
        depth = bytes[start + 8]; color = bytes[start + 9]; interlace = bytes[start + 12];
        const depths = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
        if (!depths[color]?.includes(depth) || bytes[start + 10] || bytes[start + 11] || interlace > 1) invalid();
      } else if (type === 'IHDR') invalid();
      if (type === 'PLTE') {
        if (palette || dataSeen || color === 0 || color === 4 || !length || length % 3 || length > 768 || (color === 3 && length / 3 > 2 ** depth)) invalid();
        palette = true;
      }
      if (type === 'acTL') {
        animated();
        if (animationFrames || dataSeen || length !== 8) invalid();
        animationFrames = view.getUint32(start);
        if (!animationFrames || animationFrames > 256) invalid();
      }
      if (type === 'fcTL') {
        if (!animationFrames || length !== 26 || view.getUint32(start) !== sequence++) invalid();
        const w = view.getUint32(start + 4), h = view.getUint32(start + 8);
        checked(w, h);
        if (view.getUint32(start + 12) + w > width || view.getUint32(start + 16) + h > height || bytes[start + 24] > 2 || bytes[start + 25] > 1 || ++frameCount > animationFrames) invalid();
        if (!dataSeen && (w !== width || h !== height)) invalid();
      }
      if (type === 'fdAT' && (!animationFrames || !frameCount || length < 5 || view.getUint32(start) !== sequence++)) invalid();
      if (type === 'IDAT') {
        if (dataEnded || (color === 3 && !palette)) invalid();
        dataSeen = true; data.push(bytes.subarray(start, end));
      } else if (dataSeen) dataEnded = true;
      if (type === 'IEND') {
        if (length || end + 4 !== bytes.length || !dataSeen || !data.some(chunk => chunk.length) || frameCount !== animationFrames) invalid();
        const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[color];
        const passes = interlace ? [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]] : [[0, 0, 1, 1]];
        const rows = passes.map(([x, y, dx, dy]) => {
          const w = Math.max(0, Math.ceil((width - x) / dx)), h = Math.max(0, Math.ceil((height - y) / dy));
          return { count: w ? h : 0, size: 1 + Math.ceil(w * channels * depth / 8) };
        });
        return { mime: 'image/png', width, height, png: { data, rows, rawSize: rows.reduce((n, row) => n + row.count * row.size, 0) } };
      }
      if (/^[A-Z]/.test(type) && !['IHDR', 'PLTE', 'IDAT'].includes(type)) invalid();
      offset = end + 4;
    }
    invalid();
  }
  if (bytes[0] === 255 && bytes[1] === 216) {
    let offset = 2, frame, scans = 0, entropy = 0, restart = 0;
    const quant = new Set(), huffman = new Set();
    while (offset < bytes.length) {
      if (bytes[offset++] !== 255) invalid();
      while (bytes[offset] === 255) offset++;
      const marker = bytes[offset++];
      if (marker === 217) {
        if (!frame || !scans || !entropy || offset !== bytes.length) invalid();
        return { mime: 'image/jpeg', width: frame.width, height: frame.height };
      }
      if (!marker || marker === 216 || (marker >= 208 && marker <= 215) || offset + 2 > bytes.length) invalid();
      const length = view.getUint16(offset), start = offset + 2, end = offset + length;
      if (length < 2 || end > bytes.length) invalid();
      if ([192, 193, 194].includes(marker)) {
        if (frame || length < 11) invalid();
        const height = view.getUint16(start + 1), width = view.getUint16(start + 3), count = bytes[start + 5];
        checked(width, height);
        if (bytes[start] !== 8 || !count || count > 4 || length !== 8 + count * 3) invalid();
        const components = new Map();
        let blocks = 0;
        for (let p = start + 6; p < end; p += 3) {
          const id = bytes[p], sample = bytes[p + 1], table = bytes[p + 2];
          if (components.has(id) || !(sample >> 4) || (sample >> 4) > 4 || !(sample & 15) || (sample & 15) > 4 || table > 3) invalid();
          blocks += (sample >> 4) * (sample & 15);
          components.set(id, table);
        }
        if (blocks > 10) invalid();
        frame = { width, height, components, progressive: marker === 194 };
      } else if (marker >= 192 && marker <= 207 && ![196, 200, 204].includes(marker)) unsupported();
      if (marker === 219) {
        let p = start;
        while (p < end) {
          const info = bytes[p++], precision = info >> 4, id = info & 15;
          if (precision > 1 || id > 3 || p + 64 * (precision + 1) > end) invalid();
          for (let i = 0; i < 64; i++, p += precision + 1) if (!(precision ? view.getUint16(p) : bytes[p])) invalid();
          quant.add(id);
        }
        if (p !== end || p === start) invalid();
      }
      if (marker === 196) {
        let p = start;
        while (p < end) {
          const info = bytes[p++];
          if ((info >> 4) > 1 || (info & 15) > 3 || p + 16 > end) invalid();
          let symbols = 0, left = 1;
          for (let i = 0; i < 16; i++) { const count = bytes[p++]; symbols += count; left = left * 2 - count; if (left < 0) invalid(); }
          if (!symbols || symbols > 256 || p + symbols > end) invalid();
          p += symbols; huffman.add(info);
        }
        if (p !== end || p === start) invalid();
      }
      if (marker === 221) { if (length !== 4) invalid(); restart = view.getUint16(start); }
      if (marker === 218) {
        if (!frame || length < 8) invalid();
        const count = bytes[start], spectral = bytes[end - 3], last = bytes[end - 2], approx = bytes[end - 1], seen = new Set();
        if (!count || count > frame.components.size || length !== 6 + count * 2 || spectral > last || last > 63 || (approx >> 4) > 13 || (approx & 15) > 13) invalid();
        if (!frame.progressive && (spectral !== 0 || last !== 63 || approx !== 0)) invalid();
        if (frame.progressive && ((spectral === 0 && last !== 0) || (spectral > 0 && count !== 1))) invalid();
        for (let p = start + 1; p < end - 3; p += 2) {
          const id = bytes[p], table = bytes[p + 1];
          if (seen.has(id) || !frame.components.has(id) || !quant.has(frame.components.get(id)) || (table >> 4) > 3 || (table & 15) > 3) invalid();
          if ((!frame.progressive || (spectral === 0 && (approx >> 4) === 0)) && !huffman.has(table >> 4)) invalid();
          if ((!frame.progressive || spectral > 0) && !huffman.has(16 + (table & 15))) invalid();
          seen.add(id);
        }
        scans++; offset = end;
        let scanBytes = 0;
        while (offset < bytes.length) {
          if (bytes[offset] !== 255) { offset++; scanBytes++; continue; }
          const next = bytes[offset + 1];
          if (next === 0) { offset += 2; scanBytes++; continue; }
          if (next >= 208 && next <= 215) { if (!restart) invalid(); offset += 2; continue; }
          break;
        }
        if (!scanBytes) invalid();
        entropy += scanBytes; continue;
      }
      offset = end;
    }
    invalid();
  }
  if (bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') {
    if (view.getUint32(4, true) + 8 !== bytes.length) invalid();
    let canvas, image, extended = false, alpha = false, animation = false, frames = 0;
    function frameData(start, end) {
      let result, hasAlpha = false;
      while (start + 8 <= end) {
        const type = ascii(start, 4), size = view.getUint32(start + 4, true), data = start + 8, next = data + size + (size & 1);
        if (next > end || ((size & 1) && bytes[data + size] !== 0)) invalid();
        if (type === 'ALPH') {
          if (hasAlpha || result || size < 2 || (bytes[data] & 192) || (bytes[data] & 3) > 1 || ((bytes[data] >> 4) & 3) > 1) invalid();
          hasAlpha = true;
        } else if (type === 'VP8 ') {
          if (result || size < 11) invalid();
          const tag = u24(data);
          if ((tag & 1) || ((tag >> 1) & 7) > 3 || !(tag & 16) || (tag >> 5) < 7 || (tag >> 5) + 3 >= size || ascii(data + 3, 3) !== '\x9d\x01\x2a') invalid();
          const width = view.getUint16(data + 6, true) & 16383, height = view.getUint16(data + 8, true) & 16383;
          checked(width, height); result = { width, height };
        } else if (type === 'VP8L') {
          if (result || hasAlpha || size < 6 || bytes[data] !== 47) invalid();
          const bits = view.getUint32(data + 1, true);
          if (bits >>> 29) invalid();
          const width = (bits & 16383) + 1, height = ((bits >>> 14) & 16383) + 1;
          checked(width, height); result = { width, height };
        } else invalid();
        start = next;
      }
      if (start !== end || !result) invalid();
      return result;
    }
    let offset = 12;
    while (offset + 8 <= bytes.length) {
      const type = ascii(offset, 4), size = view.getUint32(offset + 4, true), start = offset + 8, end = start + size, next = end + (size & 1);
      if (next > bytes.length || ((size & 1) && bytes[end] !== 0)) invalid();
      if (type === 'VP8X') {
        if (offset !== 12 || extended || size !== 10 || (bytes[start] & 193) || bytes[start + 1] || bytes[start + 2] || bytes[start + 3]) invalid();
        extended = true; animation = !!(bytes[start] & 2); if (animation) animated();
        canvas = { width: u24(start + 4) + 1, height: u24(start + 7) + 1 }; checked(canvas.width, canvas.height);
      } else if (type === 'ANIM') {
        if (!extended || !animation || alpha || image || size !== 6) invalid(); alpha = true;
      } else if (type === 'ANMF') {
        if (!animation || !alpha || size < 24 || (bytes[start + 15] & 252)) invalid();
        const width = u24(start + 6) + 1, height = u24(start + 9) + 1;
        checked(width, height);
        if (u24(start) * 2 + width > canvas.width || u24(start + 3) * 2 + height > canvas.height || ++frames > 256) invalid();
        const frame = frameData(start + 16, end);
        if (frame.width !== width || frame.height !== height) invalid();
      } else if (['VP8 ', 'VP8L', 'ALPH'].includes(type)) {
        if (animation || image) invalid();
        if (type === 'ALPH') {
          // The ALPH and VP8 chunks form one image; inspect both together.
          if (next + 8 > bytes.length || ascii(next, 4) !== 'VP8 ') invalid();
          const vpEnd = next + 8 + view.getUint32(next + 4, true);
          if (vpEnd + ((vpEnd - next - 8) & 1) > bytes.length) invalid();
          const imageEnd = vpEnd + ((vpEnd - next - 8) & 1);
          image = frameData(offset, imageEnd); offset = imageEnd; continue;
        }
        image = frameData(offset, next);
      }
      offset = next;
    }
    if (offset !== bytes.length || (animation ? !frames : !image)) invalid();
    const result = canvas || image;
    if (!animation && canvas && (canvas.width !== image.width || canvas.height !== image.height)) invalid();
    return { mime: 'image/webp', width: result.width, height: result.height };
  }
  unsupported();
}
