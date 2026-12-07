import { ART_IDS, artURL, imageSourceOk } from './project.js';

const cache = new Map();
const PNG = [137, 80, 78, 71, 13, 10, 26, 10];
const MAX_BYTES = 12 * 1024 * 1024;
function checkDimensions(w, h) {
  if (!w || !h || w * h > 40000000 || Math.max(w, h) > 20000)
    throw new Error('이미지는 한 변 20,000px, 4천만 화소 이하로 선택해 주세요.');
}
export function inspectImage(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length > 24 && PNG.every((v, i) => bytes[i] === v)) {
    if (view.getUint32(12) !== 0x49484452) throw new Error('PNG 파일의 헤더가 손상되었습니다.');
    checkDimensions(view.getUint32(16), view.getUint32(20));
    return 'image/png';
  }
  if (bytes[0] === 255 && bytes[1] === 216) {
    let i = 2;
    while (i + 4 < bytes.length) {
      if (bytes[i++] !== 255) break;
      while (bytes[i] === 255) i++;
      const marker = bytes[i++];
      if (marker === 217 || marker === 218 || i + 2 > bytes.length) break;
      if (marker === 1 || (marker >= 208 && marker <= 215)) continue;
      const len = view.getUint16(i);
      if (len < 2 || i + len > bytes.length) break;
      if ([192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207].includes(marker) && len >= 8) {
        checkDimensions(view.getUint16(i + 5), view.getUint16(i + 3));
        return 'image/jpeg';
      }
      i += len;
    }
    throw new Error('JPEG 이미지가 손상되었습니다.');
  }
  throw new Error('PNG 또는 JPEG 이미지 파일을 선택해 주세요.');
}
const decode = (src) =>
  new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () =>
      reject(new Error('이미지를 디코딩하지 못했습니다. 다른 PNG 또는 JPEG를 선택해 주세요.'));
    im.src = src;
  });
export function loadImage(src) {
  if (!imageSourceOk(src)) return Promise.reject(new Error('지원하지 않는 이미지입니다.'));
  if (cache.has(src)) return cache.get(src);
  const pending = (async () => {
    if (ART_IDS.includes(src)) return decode(artURL(src));
    const i = src.indexOf(','),
      s = atob(src.slice(i + 1)),
      bytes = Uint8Array.from(s, (c) => c.charCodeAt(0));
    if (!src.startsWith('data:' + inspectImage(bytes) + ';'))
      throw new Error('실제 이미지 형식이 일치하지 않습니다.');
    return decode(src);
  })().catch((e) => {
    cache.delete(src);
    throw e;
  });
  if (cache.size >= 36) cache.delete(cache.keys().next().value);
  cache.set(src, pending);
  return pending;
}
export async function readImage(file) {
  if (!file || file.size === 0 || file.size > MAX_BYTES)
    throw new Error('12MB 이하의 PNG 또는 JPEG 이미지를 선택해 주세요.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = inspectImage(bytes);
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  try {
    const im = await decode(url);
    checkDimensions(im.naturalWidth, im.naturalHeight);
    let scale = Math.min(1, 3072 / Math.max(im.naturalWidth, im.naturalHeight));
    const c = document.createElement('canvas');
    for (let i = 0; i < 4; i++) {
      c.width = Math.max(1, Math.round(im.naturalWidth * scale));
      c.height = Math.max(1, Math.round(im.naturalHeight * scale));
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      const src = c.toDataURL(mime, 0.91);
      if (src.length <= 16000000) return src;
      scale *= 0.72;
    }
    throw new Error('이미지 용량을 줄인 후 다시 선택해 주세요.');
  } finally {
    URL.revokeObjectURL(url);
  }
}
export async function validateProjectImages(project) {
  for (const src of new Set([...project.images.map((im) => im.src), project.chatProfile]))
    await loadImage(src);
  return project;
}
