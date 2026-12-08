export const RATIOS = {
  '1:1': [1080, 1080],
  '4:5': [1080, 1350],
  '9:16': [1080, 1920],
  '16:9': [1920, 1080],
};
export const LAYOUTS = {
  single: '한 장',
  'split-horizontal': '좌우 비교',
  'split-vertical': '상하 비교',
  comic: '4컷 만화',
  chat: '가상 대화',
};
export const FILTERS = {
  original: '원본',
  grayscale: '흑백',
  vintage: '빈티지',
  saturated: '고채도',
  'deep-fried': 'Deep Fried',
  red: '붉은 분노',
  jpeg: '저화질 JPEG',
  pixelate: '픽셀 깨짐',
  blur: '흐림',
  invert: '색상 반전',
  overexpose: '과노출',
  cool: '차가운 분위기',
  fisheye: '광각 왜곡',
  mosaic: '모자이크',
};
export const STICKERS = {
  laugh: '😂',
  cry: '😭',
  anger: '💢',
  sweat: '💦',
  boom: '💥',
  fire: '🔥',
  skull: '💀',
  clown: '🤡',
  eyes: '👀',
  cool: '😎',
  question: '❓',
  exclaim: '❗',
  heart: '❤️',
  star: '⭐',
  censor: '검열 바',
  mosaic: '모자이크',
  lightning: '번개',
  'anger-lines': '분노선',
  shock: '충격 효과',
  focus: '집중선',
};
export const HIGHLIGHTS = {
  circle: '빨간 원',
  rectangle: '사각형',
  arrow: '화살표',
  lines: '강조선',
  exclaim: '느낌표',
  question: '물음표',
  magnifier: '확대경',
  'zoom-box': '확대 박스',
};
export const BUBBLES = {
  talk: '대화',
  cloud: '생각 구름',
  shout: '외침',
  box: '설명 상자',
  thought: '속마음',
};
export const STYLES = {
  classic: '클래식',
  pov: 'POV',
  variety: '예능 자막',
  thought: '속마음',
  reaction: '리액션',
};
export const FONTS = {
  sans: '고딕',
  serif: '명조',
  rounded: '둥근 고딕',
  mono: '고정폭',
  impact: '굵은 제목',
};
export const PRESETS = {
  충격: { color: '#ffdf32', stroke: '#201530', strokeWidth: 9, weight: 900, shadow: true },
  당황: { color: '#a6f2ff', stroke: '#12354a', strokeWidth: 6, shadow: true },
  분노: { color: '#ff584e', stroke: '#2b1114', strokeWidth: 9, weight: 900, shadow: true },
  감동: { color: '#ffe3ef', stroke: '#77385f', strokeWidth: 4, font: 'serif', shadow: true },
  속마음: { color: '#ffffff', stroke: '#29213c', strokeWidth: 3, font: 'serif', bg: '#65557b' },
  '상황 설명': { color: '#ffffff', stroke: '#151515', strokeWidth: 1, bg: '#252525', weight: 700 },
  '궁서체 진지 모드': { color: '#1b191e', stroke: '#ffffff', strokeWidth: 3, font: 'serif' },
  '킹받는 자막': { color: '#d5fb4b', stroke: '#432251', strokeWidth: 7, spacing: 3, shadow: true },
  어이없음: { color: '#ffffff', stroke: '#1b1727', strokeWidth: 5, font: 'mono', spacing: 2 },
  '긴급 상황': { color: '#ffffff', stroke: '#c82037', strokeWidth: 7, bg: '#89112c', weight: 900 },
};
export const ART_IDS = Array.from({ length: 12 }, (_, i) => 'original-' + String(i + 1).padStart(2, '0'));
export const artURL = (id) => new URL('../assets/characters/' + id + '.svg', import.meta.url).href;
export const uid = () =>
  globalThis.crypto?.randomUUID?.() ??
  'el-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
export const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
// Image payloads are immutable strings. Share them between history snapshots.
export const copy = (obj) => {
  if (Array.isArray(obj)) return obj.map(copy);
  if (obj !== null && typeof obj === 'object')
    return Object.fromEntries(Object.entries(obj).map(([key, val]) => [key, copy(val)]));
  return obj;
};
const isColor = (v) => typeof v === 'string' && /^#[\da-f]{6}$/i.test(v);
const num = (n, d, a, b) => (Number.isFinite(n) ? clamp(n, a, b) : d);
const asText = (v, d = '', max = 1000) => (typeof v === 'string' ? v.slice(0, max) : d);
const valid = (obj, key) => typeof key === 'string' && Object.hasOwn(obj, key);
export const imageSourceOk = (s) =>
  typeof s === 'string' &&
  (ART_IDS.includes(s) ||
    (s.length <= 16000000 && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(s)));
export const makeImage = (src = 'original-01') => ({
  id: uid(),
  src,
  fit: ART_IDS.includes(src) ? 'contain' : 'cover',
  x: 0.5,
  y: 0.5,
  scale: 1,
  rotation: 0,
  opacity: 1,
  cropX: 0,
  cropY: 0,
  cropW: 1,
  cropH: 1,
});
export function makeLayer(type, kind = '', text = '') {
  const base = {
    id: uid(),
    type,
    kind,
    text,
    x: 0.5,
    y: 0.5,
    w: 0.88,
    h: 0.18,
    size: 72,
    rotation: 0,
    opacity: 1,
    color: '#ffffff',
    stroke: '#181818',
    strokeWidth: 6,
    bg: '',
    shadow: false,
    font: 'impact',
    weight: 900,
    align: 'center',
    spacing: 0,
    lineHeight: 1.12,
    tail: 'left',
  };
  if (type === 'bubble')
    Object.assign(base, {
      w: 0.58,
      h: 0.23,
      size: 51,
      color: '#171717',
      bg: '#ffffff',
      strokeWidth: 4,
      font: 'sans',
      weight: 700,
    });
  if (type === 'sticker') Object.assign(base, { w: 0.21, h: 0.21, size: 100 });
  if (type === 'highlight') Object.assign(base, { w: 0.27, h: 0.21, color: '#f04444', strokeWidth: 10 });
  return base;
}
export function layoutSlots(p) {
  const [w, h] = RATIOS[p.aspectRatio],
    g = p.gutter / Math.min(w, h),
    gx = (g * Math.min(w, h)) / w,
    gy = (g * Math.min(w, h)) / h;
  const top = p.layout === 'comic' && p.comicTitle.trim() ? 0.1 : 0;
  const cols = ['split-horizontal', 'comic'].includes(p.layout) ? 2 : 1;
  const rows = ['split-vertical', 'comic'].includes(p.layout) ? 2 : 1;
  const sw = (1 - (cols - 1) * gx) / cols,
    sh = (1 - top - (rows - 1) * gy) / rows;
  return Array.from({ length: rows * cols }, (_, i) => [
    (i % cols) * (sw + gx),
    top + Math.floor(i / cols) * (sh + gy),
    sw,
    sh,
  ]);
}
export function setAspect(p, ratio) {
  if (!valid(RATIOS, ratio)) return;
  p.aspectRatio = ratio;
  [p.canvasWidth, p.canvasHeight] = RATIOS[ratio];
}
export function createProject(m = {}) {
  const now = new Date().toISOString(),
    title = asText(m.title, '나의 밈', 120) || '나의 밈';
  const style = valid(STYLES, m.style) ? m.style : 'classic';
  const src = imageSourceOk(m.image)
    ? m.image
    : ART_IDS.includes(m.baseImageId)
      ? m.baseImageId
      : 'original-01';
  const p = {
    schemaVersion: 1,
    id: uid(),
    title,
    name: title,
    createdAt: now,
    updatedAt: now,
    layout: valid(LAYOUTS, m.layout) ? m.layout : 'single',
    background: '#fff8dc',
    gutter: 8,
    border: 0,
    images: [makeImage(src)],
    elements: [],
    style,
    filter: valid(FILTERS, m.filter) ? m.filter : 'original',
    filterIntensity: num(m.filterIntensity, 1, 0, 1),
    comicTitle: '',
    chatName: '친구',
    chatProfile: 'original-10',
    chatLeft: '#ffffff',
    chatRight: '#ffdc41',
    chatMessages: [
      { id: uid(), side: 'left', text: '오늘 뭐 해?', time: '13:05' },
      { id: uid(), side: 'right', text: '쉬느라 바빠.', time: '13:06' },
    ],
    caption: asText(m.caption),
    hashtags: Array.isArray(m.hashtags) ? m.hashtags.filter((x) => typeof x === 'string').slice(0, 15) : [],
    recommendationTags: [],
    generationMode: asText(m.generationMode, 'manual', 24),
  };
  setAspect(p, valid(RATIOS, m.aspectRatio) ? m.aspectRatio : '1:1');
  const addText = (text, y, pos = {}) => {
    if (!text) return;
    const l = makeLayer('text', '', asText(text));
    l.x = num(pos.x, 0.5, 0, 1);
    l.y = num(pos.y, y, 0, 1);
    if (style === 'variety') Object.assign(l, PRESETS['충격']);
    if (style === 'thought') Object.assign(l, PRESETS['속마음']);
    if (style === 'pov') Object.assign(l, { font: 'sans', weight: 800, size: 64 });
    if (style === 'reaction') Object.assign(l, { size: 84, rotation: -3, shadow: true });
    if (isColor(m.textColor)) l.color = m.textColor;
    if (isColor(m.strokeColor)) l.stroke = m.strokeColor;
    p.elements.push(l);
  };
  addText(m.topText === undefined ? '교수님: 간단한 과제입니다' : m.topText, 0.13, m.textPosition);
  addText(m.bottomText === undefined ? '과제 안내 5페이지' : m.bottomText, 0.86);
  for (const v of (Array.isArray(m.extraTexts) ? m.extraTexts : []).slice(0, 8))
    addText(typeof v === 'string' ? v : v?.text, 0.53, v ?? {});
  for (const v of (Array.isArray(m.speechBubbles) ? m.speechBubbles : []).slice(0, 6)) {
    const l = makeLayer('bubble', 'talk', asText(typeof v === 'string' ? v : v?.text));
    l.x = num(v?.x, 0.55, 0, 1);
    l.y = num(v?.y, 0.32, 0, 1);
    p.elements.push(l);
  }
  for (const [type, items, choices] of [
    ['sticker', m.stickers, STICKERS],
    ['highlight', m.highlights, HIGHLIGHTS],
  ]) {
    (Array.isArray(items) ? items : []).slice(0, 6).forEach((v, i) => {
      const k = typeof v === 'string' ? v : v?.kind;
      if (!valid(choices, k)) return;
      const l = makeLayer(type, k);
      l.x = num(v?.x, 0.83 - (i % 3) * 0.25, 0, 1);
      l.y = num(v?.y, type === 'sticker' ? 0.7 : 0.48, 0, 1);
      p.elements.push(l);
    });
  }
  return p;
}
const fail = () => {
  throw new Error('작업 JSON의 필수 속성, 값 또는 이미지 형식이 올바르지 않습니다.');
};
function checkText(t, max) {
  if (typeof t !== 'string' || t.length > max) fail();
}
function checkNum(n, a, b) {
  if (typeof n !== 'number' || !Number.isFinite(n) || n < a || n > b) fail();
}
function checkId(id, set) {
  checkText(id, 100);
  if (!id || set.has(id)) fail();
  set.add(id);
}
function ensureKeys(o, keys) {
  if (!o || typeof o !== 'object' || Array.isArray(o) || Object.keys(o).some((k) => !keys.includes(k)))
    fail();
}
export function validateImageCredit(credit) {
  ensureKeys(credit, ['provider', 'title', 'author', 'sourceUrl', 'license', 'licenseUrl']);
  if (credit.provider !== 'Wikimedia Commons') fail();
  for (const [key, max] of [['title', 220], ['author', 160], ['sourceUrl', 2048]]) {
    checkText(credit[key], max);
    if ((key !== 'author' && !credit[key].trim()) || /[\u0000-\u001f\u007f]/.test(credit[key])) fail();
  }
  let url;
  try { url = new URL(credit.sourceUrl); } catch { fail(); }
  if (url.origin !== 'https://commons.wikimedia.org' || url.username || url.password || url.search || url.hash ||
      !/^\/wiki\/File:.+/.test(url.pathname)) fail();
  const licenses = {
    CC0: 'https://creativecommons.org/publicdomain/zero/1.0/',
    'Public domain': 'https://creativecommons.org/publicdomain/mark/1.0/',
  };
  if (typeof credit.license !== 'string' || !Object.hasOwn(licenses, credit.license) ||
      licenses[credit.license] !== credit.licenseUrl) fail();
  return { ...credit };
}
export function validateProject(p) {
  ensureKeys(p, [
    'schemaVersion',
    'id',
    'title',
    'name',
    'createdAt',
    'updatedAt',
    'aspectRatio',
    'canvasWidth',
    'canvasHeight',
    'layout',
    'background',
    'gutter',
    'border',
    'images',
    'elements',
    'style',
    'filter',
    'filterIntensity',
    'comicTitle',
    'chatName',
    'chatProfile',
    'chatLeft',
    'chatRight',
    'chatMessages',
    'caption',
    'hashtags',
    'recommendationTags',
    'generationMode',
  ]);
  if (
    p.schemaVersion !== 1 ||
    !valid(RATIOS, p.aspectRatio) ||
    p.canvasWidth !== RATIOS[p.aspectRatio][0] ||
    p.canvasHeight !== RATIOS[p.aspectRatio][1] ||
    !valid(LAYOUTS, p.layout) ||
    !valid(FILTERS, p.filter) ||
    !valid(STYLES, p.style)
  )
    fail();
  const ids = new Set();
  checkId(p.id, ids);
  for (const k of ['title', 'name', 'chatName', 'comicTitle']) checkText(p[k], 120);
  checkText(p.caption, 1000);
  checkText(p.generationMode, 24);
  for (const k of ['createdAt', 'updatedAt']) {
    checkText(p[k], 40);
    if (!Number.isFinite(Date.parse(p[k]))) fail();
  }
  for (const k of ['background', 'chatLeft', 'chatRight']) if (!isColor(p[k])) fail();
  for (const k of ['hashtags', 'recommendationTags']) {
    if (!Array.isArray(p[k]) || p[k].length > 24) fail();
    p[k].forEach((v) => checkText(v, 100));
  }
  checkNum(p.gutter, 0, 80);
  checkNum(p.border, 0, 40);
  checkNum(p.filterIntensity, 0, 1);
  if (
    !imageSourceOk(p.chatProfile) ||
    !Array.isArray(p.images) ||
    p.images.length > 12 ||
    !Array.isArray(p.elements) ||
    p.elements.length > 100 ||
    !Array.isArray(p.chatMessages) ||
    p.chatMessages.length > 20
  )
    fail();
  for (const im of p.images) {
    ensureKeys(im, [
      'id',
      'src',
      'credit',
      'fit',
      'x',
      'y',
      'scale',
      'rotation',
      'opacity',
      'cropX',
      'cropY',
      'cropW',
      'cropH',
    ]);
    checkId(im.id, ids);
    if (!imageSourceOk(im.src)) fail();
    if (im.credit !== undefined) {
      if (!im.src.startsWith('data:image/')) fail();
      validateImageCredit(im.credit);
    }
    if (im.fit !== undefined && !['contain', 'cover'].includes(im.fit)) fail();
    for (const k of ['x', 'y', 'opacity', 'cropX', 'cropY']) checkNum(im[k], 0, 1);
    checkNum(im.scale, 0.1, 5);
    checkNum(im.rotation, -180, 180);
    checkNum(im.cropW, 0.02, 1);
    checkNum(im.cropH, 0.02, 1);
    if (im.cropX + im.cropW > 1.00001 || im.cropY + im.cropH > 1.00001) fail();
  }
  for (const l of p.elements) {
    ensureKeys(l, [
      'id',
      'type',
      'kind',
      'text',
      'x',
      'y',
      'w',
      'h',
      'size',
      'rotation',
      'opacity',
      'color',
      'stroke',
      'strokeWidth',
      'bg',
      'shadow',
      'font',
      'weight',
      'align',
      'spacing',
      'lineHeight',
      'lineBreak',
      'tail',
    ]);
    checkId(l.id, ids);
    const kindSet = { sticker: STICKERS, highlight: HIGHLIGHTS, bubble: BUBBLES };
    if (l.type !== 'text' && (!valid(kindSet, l.type) || !valid(kindSet[l.type], l.kind))) fail();
    checkText(l.kind, 30);
    if (l.lineBreak !== undefined && l.lineBreak !== 'words') fail();
    checkText(l.text, 1000);
    for (const k of ['x', 'y', 'opacity']) checkNum(l[k], 0, 1);
    for (const k of ['w', 'h']) checkNum(l[k], 0.02, 1);
    checkNum(l.size, 8, 300);
    checkNum(l.strokeWidth, 0, 32);
    checkNum(l.rotation, -180, 180);
    checkNum(l.spacing, -4, 16);
    checkNum(l.lineHeight, 0.8, 2.3);
    if (
      !isColor(l.color) ||
      !isColor(l.stroke) ||
      (l.bg !== '' && !isColor(l.bg)) ||
      typeof l.shadow !== 'boolean' ||
      !valid(FONTS, l.font) ||
      ![400, 700, 800, 900].includes(l.weight) ||
      !['left', 'center', 'right'].includes(l.align) ||
      !['left', 'right', 'none'].includes(l.tail)
    )
      fail();
  }
  for (const msg of p.chatMessages) {
    ensureKeys(msg, ['id', 'side', 'time', 'text']);
    checkId(msg.id, ids);
    checkText(msg.text, 350);
    checkText(msg.time, 8);
    if (!['left', 'right'].includes(msg.side)) fail();
  }
  return copy(p);
}
