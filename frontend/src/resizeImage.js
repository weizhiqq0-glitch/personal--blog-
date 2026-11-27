import { openImageFile } from './image-file';
export async function resizeImage(file, { maxDimension = 1600, quality = .8 } = {}) {
  const bitmap=await openImageFile(file);
  try{const scale=Math.min(1,maxDimension/bitmap.width,maxDimension/bitmap.height),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);let data=canvas.toDataURL('image/jpeg',quality);if(data.length>699075)data=canvas.toDataURL('image/jpeg',.5);if(data.length>699075)throw Error('图片压缩后仍超过512KB，请选择更小的图片');return data;}finally{bitmap.close();}
}
