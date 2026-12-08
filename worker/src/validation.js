import { ids, categories, humorStyles, instructions } from './prompt.js';
import { validateIllustration } from '../../js/scene-art.js';

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const bad = (message) => {
  throw new ApiError(400, message);
};
const upstream = () => {
  throw new ApiError(502, 'AI 응답 형식이 올바르지 않습니다. 규칙 기반 추천을 사용할 수 있습니다.');
};
const maxImage = 2 * 1024 * 1024;
const maxBody = Math.ceil(maxImage / 3) * 4 + 28_000;
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

export async function readBody(request) {
  if (!request.body) bad('요청 내용을 입력해 주세요.');
  const tooLarge = () => new ApiError(413, '전송할 이미지나 작업 데이터가 너무 큽니다.');
  if (Number(request.headers.get('content-length')) > maxBody) throw tooLarge();
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0,
    json = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBody) {
        await reader.cancel();
        throw tooLarge();
      }
      json += decoder.decode(value, { stream: true });
    }
    return JSON.parse(json + decoder.decode());
  } catch (error) {
    if (error instanceof ApiError) throw error;
    bad('유효한 UTF-8 JSON 요청이 필요합니다.');
  } finally {
    reader.releaseLock();
  }
}

// Browser analysis uploads are JPEGs freshly encoded by Canvas. Reject metadata-bearing
// files and validate the actual frame dimensions independently of any client claims.
function imageForGemini(image) {
  if (image == null) return null;
  if (!object(image) || image.mimeType !== 'image/jpeg' || typeof image.data !== 'string')
    bad('분석용 JPEG 이미지가 필요합니다.');
  if (image.data.length > Math.ceil(maxImage / 3) * 4)
    throw new ApiError(413, '분석용 이미지는 최대 2MB입니다.');
  if (!image.data.length || image.data.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(image.data))
    bad('이미지 데이터가 손상되었습니다.');
  const bytes = atob(image.data);
  if (bytes.length > maxImage) throw new ApiError(413, '분석용 이미지는 최대 2MB입니다.');
  const b = (i) => bytes.charCodeAt(i);
  const u16 = (i) => b(i) * 256 + b(i + 1);
  if (u16(0) !== 0xffd8 || u16(bytes.length - 2) !== 0xffd9) bad('JPEG 이미지를 확인해 주세요.');
  let pos = 2,
    dimensions = false,
    scan = false;
  while (pos < bytes.length - 2) {
    if (b(pos++) !== 255) break;
    while (b(pos) === 255) pos++;
    const marker = b(pos++);
    const length = u16(pos);
    if (!Number.isFinite(length) || length < 2 || pos + length > bytes.length) break;
    if (marker === 0xda) {
      scan = true;
      break;
    }
    if ((marker >= 0xe1 && marker <= 0xef) || marker === 0xfe)
      bad('메타데이터를 제거한 분석용 이미지를 사용해 주세요.');
    if ([0xc0, 0xc1, 0xc2].includes(marker) && length >= 8) {
      const w = u16(pos + 5),
        h = u16(pos + 3);
      if (!w || !h) bad('이미지 크기를 읽을 수 없습니다.');
      if (Math.max(w, h) > 1024) throw new ApiError(413, '분석용 이미지는 긴 변 1024px 이하여야 합니다.');
      dimensions = true;
    }
    pos += length;
  }
  if (!dimensions || !scan) bad('JPEG 프레임을 읽을 수 없습니다.');
  return { mimeType: 'image/jpeg', data: image.data };
}

function pick(value, allowed, fallback) {
  if (value === undefined) return fallback;
  if (!allowed.includes(value)) bad('선택한 옵션을 확인해 주세요.');
  return value;
}
function inputText(value, max) {
  if (typeof value !== 'string' || [...value].length > max) bad('입력 문구 길이 또는 형식을 확인해 주세요.');
  return value.trim();
}
export function validateRequest(body) {
  if (!object(body)) bad('올바른 요청 객체가 필요합니다.');
  if (body.consent !== true) bad('AI 분석 전 외부 전송 동의가 필요합니다.');
  if (typeof body.requestId !== 'string' || !/^[a-zA-Z0-9-]{16,64}$/.test(body.requestId))
    bad('요청 식별자가 올바르지 않습니다.');
  const text = inputText(body.text ?? '', 1000),
    image = imageForGemini(body.image);
  if (!text && !image) bad('문구나 사진을 하나 이상 입력해 주세요.');
  const intensity = body.intensity ?? 2;
  if (!Number.isInteger(intensity) || intensity < 1 || intensity > 5)
    bad('유머 강도는 1에서 5까지 선택해 주세요.');
  const instruction = pick(body.instruction, instructions, '');
  let previous = null;
  if (body.previous != null) {
    if (!object(body.previous) || JSON.stringify(body.previous).length > 8500)
      bad('이전 시안 데이터를 확인해 주세요.');
    try {
      previous = normalizeMeme(body.previous);
    } catch {
      bad('이전 시안 데이터를 확인해 주세요.');
    }
  }
  if (body.includeIllustration !== undefined && typeof body.includeIllustration !== 'boolean')
    bad('그림 생성 옵션을 확인해 주세요.');
  if (body.useImageModel !== undefined && typeof body.useImageModel !== 'boolean')
    bad('이미지 모델 사용 옵션을 확인해 주세요.');
  const includeIllustration = !image && (body.includeIllustration ?? !previous);
  const requestedMode = pick(body.visualMode, ['draw', 'search'], 'draw');
  const visualMode = includeIllustration ? requestedMode : 'draw';
  return {
    requestId: body.requestId,
    text,
    image,
    intensity,
    instruction,
    previous,
    includeIllustration,
    visualMode,
    useImageModel: includeIllustration && visualMode === 'draw' && body.useImageModel === true,
    category: pick(body.category, categories, '자동 선택'),
    humor: pick(body.humor, humorStyles, '공감형'),
    aspectRatio: pick(body.aspectRatio, ids.aspectRatio, '1:1'),
    turnstileToken: inputText(body.turnstileToken ?? '', 2048),
  };
}

const safeEnum = (value, key, fallback) => (ids[key].includes(value) ? value : fallback);
const unit = (value, fallback) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback;
const color = (value, fallback) =>
  typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
function plain(value, max = 160) {
  if (typeof value !== 'string') upstream();
  // Generated text is only ever rendered through Canvas or textContent.
  return [...value.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim()].slice(0, max).join('');
}
function strings(value, max, count, allowed) {
  if (!Array.isArray(value)) upstream();
  return value
    .map((v) => plain(v, max))
    .filter((v) => v && (!allowed || allowed.includes(v)))
    .slice(0, count);
}
export function normalizeMeme(m) {
  if (!object(m)) upstream();
  const title = plain(m.title, 64),
    topText = plain(m.topText),
    bottomText = plain(m.bottomText);
  const caption = plain(m.caption, 400),
    reason = plain(m.reason, 260);
  if (!title || (!topText && !bottomText) || !reason || !caption) upstream();
  return {
    title,
    category: safeEnum(m.category, 'category', 'daily'),
    style: safeEnum(m.style, 'style', 'classic'),
    layout: 'single',
    aspectRatio: safeEnum(m.aspectRatio, 'aspectRatio', '1:1'),
    baseImageId: safeEnum(m.baseImageId, 'baseImageId', 'original-01'),
    topText,
    bottomText,
    extraTexts: strings(m.extraTexts, 100, 2),
    speechBubbles: strings(m.speechBubbles, 100, 2),
    filter: safeEnum(m.filter, 'filter', 'original'),
    filterIntensity: unit(m.filterIntensity, 0),
    textColor: color(m.textColor, '#FFFFFF'),
    strokeColor: color(m.strokeColor, '#181818'),
    textPosition: { x: unit(m.textPosition?.x, 0.5), y: unit(m.textPosition?.y, 0.16) },
    stickers: strings(m.stickers, 20, 2, ids.stickers),
    highlights: strings(m.highlights, 20, 2, ids.highlights),
    caption,
    hashtags: strings(m.hashtags, 28, 6)
      .map((t) => t.replace(/[^\p{L}\p{N}_]/gu, ''))
      .filter(Boolean),
    reason,
  };
}
function normalizeJoke(joke, index, category) {
  if (!object(joke)) upstream();
  return normalizeMeme({
    title: joke.title,
    topText: joke.topText,
    bottomText: joke.bottomText,
    caption: joke.caption,
    hashtags: joke.hashtags,
    reason: joke.angle,
    style: ids.style[index],
    category,
    filterIntensity: 0,
    extraTexts: [], speechBubbles: [], stickers: [], highlights: [],
  });
}

function normalizeQueries(raw) {
  const invalid = () => { throw new ApiError(502, '장면에 맞는 사진 검색어를 만들지 못했습니다.'); };
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > 3) invalid();
  const queries = raw.map(query => {
    if (typeof query !== 'string' || query.length > 72) invalid();
    const words = query.trim().replace(/ +/g, ' ');
    if (!/^[a-z]+(?:[ -][a-z]+){0,6}$/.test(words)) invalid();
    return words;
  });
  if (new Set(queries).size !== queries.length) invalid();
  return queries;
}

export function normalizeResponse(raw, { scene = 'none', keepCopy = false } = {}) {
  if (!object(raw) || !object(raw.analysis)) upstream();
  const compact = scene === 'search' || (scene === 'image' && raw.jokes !== undefined);
  const drafts = compact ? raw.jokes : raw.memes;
  if (!Array.isArray(drafts) || drafts.length !== 5) upstream();
  const memes = compact
    ? drafts.map((joke, i) => normalizeJoke(joke, i, raw.analysis.category))
    : drafts.map(normalizeMeme);
  const signatures = memes.map((m) => compact && !keepCopy
    ? (m.topText + m.bottomText).normalize('NFKC').replace(/[\p{P}\s]/gu, '').toLowerCase()
    : [m.style, m.topText, m.bottomText, ...m.extraTexts, ...m.speechBubbles].join('\u001f'));
  if (new Set(signatures).size !== 5) upstream();
  const result = {
    analysis: {
      category: safeEnum(raw.analysis.category, 'category', 'daily'),
      scene: plain(raw.analysis.scene, 320),
      visualMood: plain(raw.analysis.visualMood, 180),
    },
    memes,
    generationMode: 'ai',
  };
  if (scene === 'search') {
    result.searchQueries = normalizeQueries(raw.searchQueries);
    return result;
  }
  // Internal scene description for a text-to-image provider, independent of the vector geometry.
  // Old responses can use the original illustration when no usable brief is available.
  if (typeof raw.imageBrief === 'string' && raw.imageBrief.length <= 1200) {
    const brief = raw.imageBrief.replace(/\s+/g, ' ').trim();
    if (
      brief.length >= 80 &&
      !/[\u0000-\u001f\u007f<>@]|(?:https?:\/\/|www\.)/i.test(brief) &&
      /^[\p{Script=Latin}\p{Script=Common}\p{M}]+$/u.test(brief) &&
      (brief.match(/[a-z]+/gi)?.length ?? 0) >= 12
    ) result.imageBrief = brief;
  }
  if (scene === 'vector' || scene === 'image') {
    try {
      result.illustration = validateIllustration(raw.illustration);
    } catch {
      if (scene !== 'image' || !result.imageBrief)
        throw new ApiError(502, '상황에 맞는 그림을 완성하지 못했습니다. 기기 내 추천을 사용할 수 있습니다.');
    }
  }
  return result;
}
