import { CATEGORIES, TEMPLATES } from './catalog.js';
import { RATIOS, STYLES } from './project.js';
import { loadImage } from './image-io.js';

const categoryOf = (value) => CATEGORIES.find((c) => c.id === value || c.label === value);
const clamp = (value) => Math.max(0, Math.min(1, value));
const sample = (values) => values[Math.floor(Math.random() * values.length)];
const STYLE_ORDER = {
  공감형: ['classic', 'thought', 'pov'],
  '킹받는 스타일': ['reaction', 'variety'],
  광기: ['reaction', 'variety'],
  자조형: ['thought', 'pov'],
  감성형: ['thought', 'classic'],
  반전형: ['classic', 'reaction'],
  상황극: ['pov', 'thought'],
  '한국 예능': ['variety', 'reaction'],
  '인터넷 커뮤니티': ['pov', 'reaction'],
  '귀여운 스타일': ['thought', 'classic'],
  블랙코미디: ['thought', 'reaction'],
};
const STYLE_KEYS = Object.keys(STYLES);
const lastBatch = new Map();
let lastRandom = '';

export function randomTemplate(category = 'auto') {
  const bucket = categoryOf(category);
  const candidates = TEMPLATES.filter((m) => (!bucket || m.category === bucket.id) && m.id !== lastRandom);
  const result = sample(candidates);
  lastRandom = result.id;
  return structuredClone(result);
}

function rgbToHex(channels) {
  return '#' + channels.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('');
}

// Sample on a small raster. Only local, validated resources can reach loadImage.
export async function analyzeImage(src) {
  const image = await loadImage(src);
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 32;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff8dc';
  ctx.fillRect(0, 0, 32, 32);
  ctx.drawImage(image, 0, 0, 32, 32);
  const { data } = ctx.getImageData(0, 0, 32, 32);
  const buckets = new Map();
  let lum = 0,
    sat = 0,
    top = 0,
    bottom = 0;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i],
      g = data[i + 1],
      b = data[i + 2],
      max = Math.max(r, g, b),
      min = Math.min(r, g, b);
    const brightness = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    lum += brightness;
    sat += max ? (max - min) / max : 0;
    if (i < 32 * 8 * 4) top += brightness;
    if (i >= 32 * 24 * 4) bottom += brightness;
    const key = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5);
    const bucket = buckets.get(key) || [0, 0, 0, 0];
    bucket[0]++;
    bucket[1] += r;
    bucket[2] += g;
    bucket[3] += b;
    buckets.set(key, bucket);
  }
  const palette = [...buckets.values()]
    .sort((a, b) => b[0] - a[0])
    .slice(0, 4)
    .map(([n, r, g, b]) => rgbToHex([r / n, g / n, b / n]));
  return {
    brightness: lum / 1024,
    saturation: sat / 1024,
    color: palette[0],
    palette,
    top: top / 256,
    bottom: bottom / 256,
  };
}

function matchCategory(input, explicit) {
  if (explicit) return explicit;
  const ranked = CATEGORIES.map((c) => ({
    c,
    score: c.keywords.reduce((sum, k) => sum + (input.includes(k) ? k.length : 0), 0),
  }));
  ranked.sort((a, b) => b.score - a.score);
  return ranked[0].score ? ranked[0].c : categoryOf('daily');
}

const actionHumor = {
  '더 킹받게': '킹받는 스타일',
  '더 황당하게': '광기',
  '더 귀엽게': '귀여운 스타일',
  '더 과장되게': '광기',
  '한국 예능 스타일로': '한국 예능',
  '인터넷 커뮤니티 스타일로': '인터넷 커뮤니티',
  '더 공감되게': '공감형',
  '더 웃기게': '반전형',
};
const shortLines = [
  ['잠깐만.', '이게 맞나?'],
  ['오늘의 나', '재부팅 필요'],
  ['예상했다.', '예상만 했다.'],
  ['현실 접속', '다시 나갈게요'],
  ['분명 쉬웠는데', '분명히…'],
];
const genericBottom = [
  '이 장면, 리허설한 적 없는데요.',
  '표정은 침착. 머릿속은 재부팅 중.',
  '오늘도 대본 밖입니다.',
  '잠깐만요, 생각할 시간 좀…',
  '이것도 경험치로 쳐주시나요?',
];
const funnyBottom = {
  '킹받는 스타일': ['아무튼 저의 계획이었습니다.', '이 정도면 재능 아닐까요?', '완벽합니다. 저 빼고요.'],
  광기: [
    '이 장면을 위해 지구가 한 바퀴 돌았다.',
    '여기서 박수 치면 되는 건가요?',
    '지금부터 이게 정상입니다.',
  ],
  자조형: ['고생은 제가, 교훈은 내일의 제가.', '이 경험치 어디서 쓰나요.', '저는 저랑 팀플하기 힘들어요.'],
  감성형: ['그래도 오늘은 오늘만의 장면.', '조금 느려도 귀가는 합니다.', '한숨 쉬고, 한 모금 더.'],
  반전형: ['여기까지가 예고편이었대요.', '좋은 소식: 아직 시작 전입니다.', '그런데 이제 제 차례라고요?'],
  상황극: [
    '감독님, 저 대본 못 받았어요.',
    '잠깐 정지! 이 장면 다시 갈게요.',
    '이 역할에 제가 캐스팅됐다고요?',
  ],
  '한국 예능': [
    '※ 제작진도 잠시 말을 잃었습니다 ※',
    '이때까지만 해도 그는 몰랐다.',
    '현장에 흐르는 수상한 정적…',
  ],
  '인터넷 커뮤니티': ['이거 나만 이럼?', '일단 저장… 내일의 내가 보겠지.', '이 장면 겪어 본 사람 손.'],
  '귀여운 스타일': [
    '저 지금 생각 굽는 중이에요.',
    '토닥 한 번 받고 다시 할게요.',
    '오늘치 용기는 간식으로 충전!',
  ],
  블랙코미디: [
    '희망은 남았다. 일단 영수증부터.',
    '제 계획은 지금 묵념 중입니다.',
    '지나고 보면 웃긴다는데 언제쯤일까요.',
  ],
};
function snippet(value, max) {
  return [...value].length <= max ? value : [...value].slice(0, max - 1).join('') + '…';
}
function contextualWords(s) {
  return s.toLowerCase().match(/[가-힣a-z0-9]{2,}/gu) || [];
}
function composeLook(m, style, stats, i, intensity) {
  m.style = style;
  if (style === 'variety') {
    m.textColor = '#ffe168';
    m.strokeColor = '#302230';
    m.stickers = ['shock'];
  }
  if (style === 'thought') {
    m.stickers = ['sweat'];
    m.filter = 'vintage';
    m.filterIntensity = 0.22;
  }
  if (style === 'reaction') {
    m.highlights = ['lines'];
    m.stickers = [intensity >= 4 ? 'boom' : 'exclaim'];
  }
  if (style === 'pov' && !/^POV/i.test(m.topText)) m.topText = 'POV: ' + m.topText;
  if (stats && Number.isFinite(stats.brightness)) {
    if (clamp(stats.saturation) < 0.24 && i % 2) {
      m.filter = 'saturated';
      m.filterIntensity = 0.35;
    }
    if (stats.brightness < 0.23 && i % 2 === 0) {
      m.filter = 'overexpose';
      m.filterIntensity = 0.25;
    }
    const strip = Number.isFinite(stats.top) ? stats.top : stats.brightness;
    if (style !== 'variety') {
      m.textColor = strip > 0.68 ? '#202020' : '#ffffff';
      m.strokeColor = strip > 0.68 ? '#ffffff' : '#202020';
    }
    if (i === 3 && /^#[a-f\d]{6}$/i.test(stats.color)) {
      m.textColor = stats.color;
      m.strokeColor = stats.brightness > 0.48 ? '#202020' : '#ffffff';
    }
  }
}

export function recommendOffline(options = {}) {
  const input = String(options.text || '')
    .trim()
    .slice(0, 1000);
  const images = Array.isArray(options.images) ? options.images : options.image ? [options.image] : [];
  const category = matchCategory(input, categoryOf(options.category));
  const action = options.action || options.instruction || '';
  const previous = options.previous?.title ? options.previous : null;
  const key = category.id + '|' + input + '|' + (options.humor || '') + '|' + images.length;
  const seen = lastBatch.get(key) || [];
  const humor =
    actionHumor[action] ||
    (options.humor === '랜덤'
      ? sample(Object.keys(STYLE_ORDER))
      : options.humor || options.style || '공감형');
  const preferred = STYLE_ORDER[humor] || STYLE_ORDER['공감형'];
  const intensity = Math.max(1, Math.min(5, +options.intensity || 2));
  const ratio = Object.hasOwn(RATIOS, options.aspectRatio) ? options.aspectRatio : '1:1';
  const terms = contextualWords(input);
  const score = (m) => {
    const text = m.title + ' ' + m.topText + ' ' + m.bottomText;
    let total = m.category === category.id ? 24 : 0;
    for (const term of terms) if (text.includes(term)) total += 8;
    total += m.style === preferred[0] ? 3 : preferred.includes(m.style) ? 1.5 : 0;
    if (seen.includes(m.id)) total -= action ? 8 : 1;
    if (previous && m.title === previous.title) total -= 12;
    if (ratio === '9:16' && m.style === 'pov') total += 2;
    if (images.length >= 2 && m.style === 'classic') total += 2;
    if (options.imageStats?.saturation < 0.24 && m.filter === 'saturated') total += 2;
    if (intensity >= 4 && ['variety', 'reaction'].includes(m.style)) total += 2;
    return total + Math.random() * 1.2;
  };
  const picked = TEMPLATES.map((m) => ({ m, score: score(m) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map((c) => c.m);
  const matched =
    category.keywords.some((word) => input.includes(word)) ||
    picked.some((m) => terms.some((w) => (m.title + m.topText).includes(w)));
  const modeLook = action === '스타일만 다시 생성' && previous;
  const modeText = action === '문구만 다시 생성' && previous;
  const styles = [...new Set([...preferred, ...STYLE_KEYS])];
  const variant = seen.length ? 1 : 0;
  const memes = picked.map((base, i) => {
    const m = structuredClone(base);
    m.aspectRatio = ratio;
    m.layout = 'single';
    m.generationMode = 'rules';
    const contextual = Boolean(input) && (!matched || (i === 0 && input !== m.topText));
    if (contextual) {
      m.topText = snippet(input, 60);
      const tails = [...(funnyBottom[humor] || []), ...genericBottom];
      m.bottomText = tails[(i + variant) % tails.length];
    } else if (actionHumor[action] && funnyBottom[humor] && i % 2 === 0) {
      const tails = funnyBottom[humor];
      m.bottomText = tails[(i + variant) % tails.length];
    }
    if (images.length >= 4 && i === 3) m.layout = 'comic';
    else if (images.length >= 2 && (i === 2 || i === 4))
      m.layout = ratio === '9:16' || i === 4 ? 'split-vertical' : 'split-horizontal';
    const chosenStyle = modeLook
      ? STYLE_KEYS[(i + Math.max(0, STYLE_KEYS.indexOf(previous.style)) + 1) % STYLE_KEYS.length]
      : styles[i % styles.length];
    composeLook(m, chosenStyle, options.imageStats, i, intensity);
    if (action === '더 짧게') {
      [m.topText, m.bottomText] = shortLines[i];
    }
    if (modeLook) {
      for (const k of [
        'topText',
        'bottomText',
        'extraTexts',
        'speechBubbles',
        'caption',
        'hashtags',
        'baseImageId',
      ])
        if (previous[k] !== undefined) m[k] = structuredClone(previous[k]);
      m.title = previous.title + ' · ' + STYLES[m.style];
    } else if (modeText) {
      for (const k of [
        'style',
        'layout',
        'filter',
        'filterIntensity',
        'stickers',
        'highlights',
        'textColor',
        'strokeColor',
        'textPosition',
        'baseImageId',
        'aspectRatio',
      ])
        if (previous[k] !== undefined) m[k] = structuredClone(previous[k]);
    }
    if (!modeLook) m.caption = m.topText + ' ' + m.bottomText;
    m.reason =
      category.label +
      ' 문구 모음에서 ' +
      STYLES[m.style] +
      ' 스타일을 골랐습니다.' +
      (images.length ? ' 등록한 사진에 자막을 합성합니다.' : '');
    return m;
  });
  lastBatch.set(
    key,
    picked.map((m) => m.id),
  );
  if (lastBatch.size > 20) lastBatch.delete(lastBatch.keys().next().value);
  return {
    analysis: {
      category: category.id,
      scene: category.label,
      visualMood: images.length ? '색상·밝기 기반 배치' : '기본 캐릭터 선택',
    },
    memes,
    mode: 'rules',
    generationMode: 'rules',
  };
}
