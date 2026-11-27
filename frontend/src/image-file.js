import { inspectImage, SOURCE_LIMITS } from '../../shared/image-validation.mjs';

// Read bounded bytes and inspect dimensions BEFORE asking the browser to decode.
// Browser MIME and extensions are hints only; the file contents decide its type.
export async function openImageFile(file, maxBytes = 10 * 1024 * 1024) {
  if (!file || !file.size || file.size > maxBytes) throw Error(`请选择${maxBytes / 1024 / 1024}MB以内的 PNG、JPEG 或 WebP 图片`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const metadata = inspectImage(bytes, SOURCE_LIMITS);
  let bitmap;
  try { bitmap = await createImageBitmap(new Blob([bytes], { type: metadata.mime })); }
  catch { throw Error('图片无法解码，可能已损坏或格式不受支持，请换一张图片'); }
  const { width, height } = bitmap;
  if (!width || !height || width > SOURCE_LIMITS.maxDimension || height > SOURCE_LIMITS.maxDimension || width * height > SOURCE_LIMITS.maxPixels) {
    bitmap.close(); throw Error('图片实际分辨率过大，请先缩小图片');
  }
  return bitmap;
}
