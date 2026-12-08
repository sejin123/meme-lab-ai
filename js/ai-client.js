import { WORKER_URL } from './config.js';

const unconfigured = 'AI 서버가 연결되지 않아 규칙 기반 추천을 사용합니다.';
const failure = (status, message) => Object.assign(new Error(message), { status });
const local = (name) => ['localhost', '127.0.0.1', '[::1]'].includes(name);
function workerOrigin() {
  if (!WORKER_URL) return '';
  try {
    const url = new URL(WORKER_URL);
    if (
      url.pathname !== '/' ||
      url.search ||
      url.hash ||
      url.username ||
      url.password ||
      !(url.protocol === 'https:' || (url.protocol === 'http:' && local(url.hostname)))
    )
      return '';
    return url.origin;
  } catch {
    return '';
  }
}
export async function getAIStatus({ signal } = {}) {
  const origin = workerOrigin();
  const unavailable = (message) => ({ available: false, message, turnstileSiteKey: '' });
  if (!origin) return unavailable(unconfigured);
  try {
    const timeout = AbortSignal.timeout(5000);
    const res = await fetch(origin + '/api/status', {
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
    });
    const result = await res.json();
    if (!res.ok || typeof result.available !== 'boolean')
      return unavailable('AI 서버 상태를 확인할 수 없습니다.');
    return {
      available: result.available,
      message: String(result.message || ''),
      turnstileSiteKey: String(result.turnstileSiteKey || ''),
    };
  } catch (error) {
    if (signal?.aborted) throw error;
    return unavailable('AI 서버에 연결할 수 없어 규칙 기반 추천을 사용합니다.');
  }
}

function stripJpegMetadata(base64) {
  const bytes = atob(base64);
  const u16 = (i) => bytes.charCodeAt(i) * 256 + bytes.charCodeAt(i + 1);
  if (u16(0) !== 0xffd8) throw new Error();
  let pos = 2;
  const parts = [bytes.slice(0, 2)];
  // Fresh Canvas JPEGs can contain an ICC profile even when the input has no
  // metadata. Keep frame/table data and the scan; omit APP and comment segments.
  while (pos < bytes.length - 2) {
    const start = pos;
    if (bytes.charCodeAt(pos++) !== 255) break;
    while (bytes.charCodeAt(pos) === 255) pos++;
    const marker = bytes.charCodeAt(pos++);
    if (marker === 0xda) {
      parts.push(bytes.slice(start));
      return btoa(parts.join(''));
    }
    const len = u16(pos);
    if (!Number.isFinite(len) || len < 2 || pos + len > bytes.length) break;
    pos += len;
    if ((marker < 0xe0 || marker > 0xef) && marker !== 0xfe) parts.push(bytes.slice(start, pos));
  }
  throw new Error();
}

export async function prepareAnalysisImage(source) {
  if (!source) return null;
  let src;
  const blob = source instanceof Blob;
  if (blob && source.size <= 20 * 1024 * 1024 && ['image/jpeg', 'image/png', ''].includes(source.type))
    src = URL.createObjectURL(source);
  else if (
    typeof source === 'string' &&
    source.length < 28_000_000 &&
    /^data:image\/(jpeg|png);base64,[a-zA-Z0-9+/]+=*$/i.test(source)
  )
    src = source;
  else throw failure(400, '분석할 PNG 또는 JPEG 이미지를 확인해 주세요.');
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    if (!img.naturalWidth || !img.naturalHeight || img.naturalWidth * img.naturalHeight > 48_000_000)
      throw new Error();
    const scale = Math.min(1, 1024 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL('image/jpeg', 0.82);
    const data = url.split(',')[1];
    if (
      !url.startsWith('data:image/jpeg;base64,') ||
      !data?.length ||
      data.length > Math.ceil((2 * 1024 * 1024) / 3) * 4
    )
      throw new Error();
    return { mimeType: 'image/jpeg', data: stripJpegMetadata(data) };
  } catch {
    throw failure(400, '분석용 이미지로 변환하지 못했습니다. 다른 PNG 또는 JPEG를 선택해 주세요.');
  } finally {
    if (blob) URL.revokeObjectURL(src);
  }
}

let generating = false;
export async function generateMemes(
  {
    text = '',
    image = null,
    humor = '공감형',
    category = '자동 선택',
    intensity = 2,
    aspectRatio = '1:1',
    instruction = '',
    previous = null,
    includeIllustration,
    visualMode = 'draw',
    useImageModel = false,
    consent = false,
    turnstileToken = '',
  },
  { signal } = {},
) {
  if (!consent) throw failure(400, 'AI 분석 전 외부 전송 동의가 필요합니다.');
  const origin = workerOrigin();
  if (!origin) throw failure(503, unconfigured);
  if (typeof text !== 'string' || [...text].length > 1000 || (!text.trim() && !image))
    throw failure(400, '사진 또는 1,000자 이내의 문구를 입력해 주세요.');
  if (generating) throw failure(429, '이미 밈을 생성하고 있습니다.');
  generating = true;
  try {
    signal?.throwIfAborted();
    const analysisImage = await prepareAnalysisImage(image);
    signal?.throwIfAborted();
    const mode = !analysisImage && visualMode === 'search' ? 'search' : 'draw';
    const requestImageModel = mode === 'draw' && !analysisImage && includeIllustration === true && useImageModel === true;
    const drawsScene = !analysisImage && (includeIllustration ?? !previous);
    const timeout = AbortSignal.timeout(requestImageModel || (drawsScene && mode === 'search') ? 65_000 : drawsScene ? 49_000 : 38_000);
    const response = await fetch(origin + '/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      body: JSON.stringify({
        requestId: crypto.randomUUID(),
        consent: true,
        text,
        humor,
        category,
        intensity: Number(intensity),
        aspectRatio,
        instruction,
        previous,
        includeIllustration,
        visualMode: mode,
        useImageModel: requestImageModel,
        turnstileToken,
        image: analysisImage,
      }),
    });
    const result = await response.json();
    if (!response.ok)
      throw failure(
        response.status,
        typeof result.error === 'string' ? result.error : 'AI 서비스에 연결하지 못했습니다.',
      );
    if (result.generationMode !== 'ai' || !Array.isArray(result.memes) || result.memes.length !== 5)
      throw failure(502, 'AI 응답을 확인할 수 없습니다.');
    return result;
  } catch (error) {
    if (signal?.aborted) throw new DOMException('생성을 취소했습니다.', 'AbortError');
    if (error.status) throw error;
    if (error.name === 'TimeoutError') throw failure(504, 'AI 응답 시간이 초과되었습니다.');
    throw failure(502, 'AI 서버에서 응답을 받지 못했습니다.');
  } finally {
    generating = false;
  }
}

let loadingTurnstile;
function loadTurnstile() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (!loadingTurnstile)
    loadingTurnstile = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      const timer = setTimeout(() => finish(false), 12000);
      function finish(ok) {
        clearTimeout(timer);
        if (ok && window.turnstile) resolve(window.turnstile);
        else {
          script.remove();
          loadingTurnstile = null;
          reject(failure(503, '사람 확인을 불러올 수 없습니다.'));
        }
      }
      script.async = true;
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.onload = () => finish(true);
      script.onerror = () => finish(false);
      document.head.append(script);
    });
  return loadingTurnstile;
}
export async function requestTurnstileToken(container, siteKey, { signal } = {}) {
  if (!siteKey) return '';
  signal?.throwIfAborted();
  const widget = await loadTurnstile();
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    let id;
    function finish(token, error) {
      signal?.removeEventListener('abort', abort);
      if (id !== undefined) widget.remove(id);
      if (error) reject(error);
      else resolve(token);
    }
    const abort = () => finish('', new DOMException('사람 확인을 취소했습니다.', 'AbortError'));
    const failed = () => finish('', failure(400, '사람 확인을 완료하지 못했습니다.'));
    signal?.addEventListener('abort', abort, { once: true });
    id = widget.render(container, {
      sitekey: siteKey,
      action: 'generate',
      language: 'ko',
      callback: (token) => finish(token),
      'error-callback': failed,
      'timeout-callback': failed,
      'expired-callback': failed,
    });
  });
}
