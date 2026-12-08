import { ApiError } from './validation.js';
import { imageDataUrl } from './scene-image.js';

const COMMONS = 'https://commons.wikimedia.org';
const MEDIA = ['https://upload.wikimedia.org', 'https://thumb.wikimedia.org'];
const USER_AGENT = 'MemeLabAI/1.0 (https://github.com/sejin123/meme-lab-ai)';
const LICENSE_FIELDS = 'License|LicenseShortName|Artist|AttributionRequired|Restrictions|Copyrighted|ImageDescription';
const STOPWORDS = new Set('a an the and or of in on at to as from with for is close up closeup photo photograph image picture reaction'.split(' '));
const SPECIAL_FORMAT = /\b(?:diagram|specimen|microscope|microscopy|map|poster|engraving|manuscript|painting|drawing|logo|screenshot|collage|plate|sheet music|coat of arms)\b/gi;
const unavailable = () => new ApiError(503, '위키미디어 공용에서 사진을 가져올 수 없습니다. 잠시 후 다시 시도해 주세요.');
const noMatch = () => new ApiError(404, '이 상황에 어울리는 공개 사용 사진을 찾지 못했습니다. 사진에 보일 대상이나 행동을 더 구체적으로 적어 주세요.');

// Commons returns HTML for some metadata, including linked artist names. Keep text only.
function plain(value, limit) {
  if (typeof value !== 'string') return '';
  const entities = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };
  return value.slice(0, 8192).replace(/<[^>]*>/g, ' ')
    .replace(/&(amp|quot|apos|lt|gt|nbsp|#\d{1,7}|#x[\da-f]{1,6});/gi, (_, key) => {
      if (key[0] !== '#') return entities[key.toLowerCase()];
      const hex = key[1].toLowerCase() === 'x';
      const code = Number.parseInt(key.slice(hex ? 2 : 1), hex ? 16 : 10);
      return code >= 32 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
    }).replace(/[<>\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, limit);
}

function keywords(text) {
  return (text.toLowerCase().match(/[a-z0-9]+/g) || []).filter(w => w.length > 1 && !STOPWORDS.has(w));
}

function words(text) {
  return [...new Set(keywords(text).map(w => w.length > 3 ? w.replace(/ies$/, 'y').replace(/(?<!s)s$/, '') : w))];
}

function allowedUrl(raw, origins, path) {
  try {
    const url = new URL(raw);
    if (url.href.length <= 2048 && origins.includes(url.origin) && !url.username && !url.password &&
        url.pathname.startsWith(path) && url.pathname.length > path.length) {
      url.search = '';
      url.hash = '';
      return url.href;
    }
  } catch { /* Skip invalid provider metadata. */ }
  return null;
}

function candidate(page, query, terms) {
  const info = page?.imageinfo?.[0], meta = info?.extmetadata;
  if (page?.ns !== 6 || !/^File:/i.test(page.title) || !['image/jpeg', 'image/png'].includes(info?.mime) || !meta) return null;
  const field = key => meta[key]?.value;
  if (String(field('Restrictions') || '').trim() || /^true$/i.test(field('AttributionRequired'))) return null;
  const cc0 = field('License') === 'cc0' && field('LicenseShortName') === 'CC0';
  const pd = field('License') === 'pd' && field('LicenseShortName') === 'Public domain' && !/^true$/i.test(field('Copyrighted'));
  if (!cc0 && !pd) return null;

  const title = plain(page.title.slice(5).replace(/_/g, ' '), 220);
  const sourceUrl = allowedUrl(info.descriptionurl, [COMMONS], '/wiki/File:');
  const imageUrl = allowedUrl(info.thumburl || info.url, MEDIA, '/wikipedia/commons/');
  const width = info.thumburl ? info.thumbwidth : info.width, height = info.thumburl ? info.thumbheight : info.height;
  if (!title || !sourceUrl || !imageUrl || !Number.isInteger(width) || !Number.isInteger(height) ||
      Math.min(width, height) < 220 || Math.max(width, height) > 4096 || width * height > 8_000_000 ||
      Math.max(width / height, height / width) > 3) return null;

  const special = title.replace(/[_-]/g, ' ').match(SPECIAL_FORMAT) || [];
  if (special.some(kind => !query.includes(kind.toLowerCase()))) return null;
  const titleWords = words(title), description = words(plain(field('ImageDescription'), 800));
  const titleHits = terms.filter(w => titleWords.includes(w)).length;
  const allHits = terms.filter(w => titleWords.includes(w) || description.includes(w)).length;
  if (allHits < Math.ceil(terms.length * 0.7)) return null;
  return {
    rank: titleHits * 3 + allHits,
    imageUrl,
    imageCredit: {
      provider: 'Wikimedia Commons', title, sourceUrl, author: plain(field('Artist'), 160) || '작자 미상',
      license: cc0 ? 'CC0' : 'Public domain',
      licenseUrl: 'https://creativecommons.org/publicdomain/' + (cc0 ? 'zero' : 'mark') + '/1.0/',
    },
  };
}

// Enforce size on the decoded response stream as Content-Length can be absent or compressed.
async function readBytes(response, limit) {
  if (!response.body || Number(response.headers.get('Content-Length')) > limit) {
    await response.body?.cancel();
    throw unavailable();
  }
  const reader = response.body.getReader(), chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw unavailable();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const part of chunks) {
    bytes.set(part, offset);
    offset += part.byteLength;
  }
  return bytes;
}

async function search(query, fetcher, signal) {
  const url = new URL('/w/api.php', COMMONS);
  url.search = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', generator: 'search', gsrnamespace: '6',
    gsrlimit: '12', gsrsearch: query + ' filetype:bitmap haslicense:unrestricted', prop: 'imageinfo',
    iiprop: 'url|mime|size|extmetadata', iiextmetadatafilter: LICENSE_FIELDS, iiextmetadatalanguage: 'en', iiurlwidth: '960',
  });
  const response = await fetcher(url.href, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }, redirect: 'manual', signal });
  if (!response.ok) {
    await response.body?.cancel();
    throw unavailable();
  }
  const data = JSON.parse(new TextDecoder().decode(await readBytes(response, 768 * 1024)));
  if (data.error || (!Array.isArray(data.query?.pages) && data.batchcomplete !== true)) throw unavailable();
  const terms = words(query);
  return (data.query?.pages || []).slice(0, 12).sort((a, b) => a.index - b.index)
    .map(page => candidate(page, query, terms)).filter(Boolean).sort((a, b) => b.rank - a.rank);
}

async function raster(url, fetcher, signal) {
  const response = await fetcher(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'image/jpeg,image/png' }, redirect: 'manual', signal });
  if (!response.ok || !/^image\/(?:jpeg|png)(?:;|$)/i.test(response.headers.get('Content-Type') || '')) {
    await response.body?.cancel();
    if (response.status === 404 || response.status === 410) return null;
    throw unavailable();
  }
  const bytes = await readBytes(response, 2 * 1024 * 1024);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 16384) binary += String.fromCharCode(...bytes.subarray(i, i + 16384));
  const result = imageDataUrl(btoa(binary));
  if (!result) throw unavailable();
  return result;
}

/** Resolve the most specific usable search first, with no user photo or raw situation sent to Commons. */
export async function searchInternetImage(queries, signal, fetcher = fetch) {
  signal?.throwIfAborted();
  const deadline = AbortSignal.timeout(16_000);
  const stop = signal ? AbortSignal.any([signal, deadline]) : deadline;
  const seen = new Set();
  const searches = (Array.isArray(queries) ? queries : []).slice(0, 3)
    .filter(q => typeof q === 'string' && q.length <= 160)
    .map(q => q.toLowerCase().replace(/[^a-z0-9 -]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(q => words(q).length);
  const priority = new Set(searches);
  // After all model searches, keep the leading subject and action, without broadening to a subject alone.
  const coreWords = keywords(searches[0] || '').slice(0, 2);
  const core = coreWords.join(' ');
  const addCore = coreWords.length === 2 && !priority.has(core);
  let mediaFailed = false;
  try {
    for (const query of [...priority, ...(addCore ? [core] : [])]) {
      const matches = await search(query, fetcher, stop);
      const maxCandidates = addCore && query === core ? 1 : 3;
      for (const match of matches.filter(m => !seen.has(m.imageUrl)).slice(0, maxCandidates)) {
        seen.add(match.imageUrl);
        try {
          const sceneImage = await raster(match.imageUrl, fetcher, stop);
          if (sceneImage) return { sceneImage, imageCredit: match.imageCredit };
        } catch {
          stop.throwIfAborted();
          mediaFailed = true;
        }
      }
    }
  } catch {
    signal?.throwIfAborted();
    throw unavailable();
  }
  if (mediaFailed) throw unavailable();
  throw noMatch();
}
