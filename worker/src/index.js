import { ApiError, readBody, validateRequest } from './validation.js';
import { callGemini } from './gemini.js';
import { generateSceneImage } from './scene-image.js';
import { searchInternetImage } from './internet-image.js';
import { anonymousActor, limits } from './rate-limit.js';
export { Quota } from './rate-limit.js';

// Only models explicitly reviewed for the free tier and this structured-output configuration.
const approvedModels = new Set(['gemini-3.1-flash-lite']);
function configured(env) {
  return Boolean(
    env.GEMINI_API_KEY &&
    env.QUOTA &&
    approvedModels.has(env.GEMINI_MODEL) &&
    Object.values(limits(env)).every(Boolean) &&
    Boolean(env.TURNSTILE_SECRET_KEY) === Boolean(env.TURNSTILE_SITE_KEY),
  );
}
async function verifyChallenge(env, token, origin, fetcher) {
  if (!env.TURNSTILE_SECRET_KEY) return;
  if (!token) throw new ApiError(400, '사람 확인을 완료해 주세요.');
  let reply;
  try {
    const body = new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY, response: token });
    const response = await fetcher('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body,
      signal: AbortSignal.timeout(5000),
      redirect: 'manual',
    });
    if (!response.ok) throw new Error();
    reply = await response.json();
  } catch {
    throw new ApiError(503, '사람 확인 서비스에 연결할 수 없습니다.');
  }
  if (!reply.success || reply.action !== 'generate' || reply.hostname !== new URL(origin).hostname)
    throw new ApiError(400, '사람 확인이 만료되었거나 일치하지 않습니다. 다시 시도해 주세요.');
}
export async function handle(request, env, fetcher = fetch) {
  const headers = { Vary: 'Origin', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  const json = (value, status = 200) => Response.json(value, { status, headers });
  const origin = request.headers.get('Origin');
  const allowed = (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
  const path = new URL(request.url).pathname;
  if (path !== '/api/status' && path !== '/api/generate')
    return json({ error: 'API 경로를 확인해 주세요.' }, 404);
  if ((origin && !allowed.includes(origin)) || (!origin && path === '/api/generate'))
    return json({ error: '허용되지 않은 웹사이트입니다.' }, 403);
  if (origin) headers['Access-Control-Allow-Origin'] = origin;
  const method = path === '/api/status' ? 'GET' : 'POST';
  if (request.method === 'OPTIONS') {
    if (request.headers.get('Access-Control-Request-Method') !== method)
      return json({ error: '허용되지 않은 메서드입니다.' }, 405);
    return new Response(null, {
      status: 204,
      headers: {
        ...headers,
        'Access-Control-Allow-Methods': method,
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '600',
      },
    });
  }
  if (request.method !== method)
    return new Response(JSON.stringify({ error: '허용되지 않은 메서드입니다.' }), {
      status: 405,
      headers: { ...headers, Allow: method, 'Content-Type': 'application/json; charset=utf-8' },
    });
  const available = configured(env);
  if (path === '/api/status')
    return json({
      available,
      message: available
        ? 'AI 요청을 보낼 수 있습니다.'
        : 'AI 연결 설정이 필요합니다. 규칙 기반 추천을 이용할 수 있습니다.',
      turnstileSiteKey: env.TURNSTILE_SITE_KEY || '',
    });
  try {
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') ?? ''))
      throw new ApiError(415, 'application/json 형식으로 전송해 주세요.');
    if (!available)
      throw new ApiError(503, 'AI 연결 설정이 필요합니다. 규칙 기반 추천을 사용할 수 있습니다.');
    const input = validateRequest(await readBody(request));
    await verifyChallenge(env, input.turnstileToken, origin, fetcher);
    // Cloudflare overwrites CF-Connecting-IP for requests entering its public edge.
    const actor = await anonymousActor(
      request.headers.get('CF-Connecting-IP') || 'local-shared',
      env.GEMINI_API_KEY,
    );
    const quota = env.QUOTA.get(env.QUOTA.idFromName('global-free-tier'));
    const decision = await quota.fetch('https://quota.internal/reserve', {
      method: 'POST',
      body: JSON.stringify({ actor, requestId: input.requestId }),
    });
    if (decision.status === 429) throw new ApiError(429, (await decision.json()).error);
    if (!decision.ok) throw new ApiError(503, '무료 사용량 확인에 실패했습니다.');
    const { imageBrief, searchQueries, ...result } = await callGemini(env, input, request.signal, fetcher);
    if (input.includeIllustration && input.visualMode === 'search') {
      const match = await searchInternetImage(searchQueries, request.signal, fetcher);
      if (!match?.sceneImage || !match.imageCredit)
        throw new ApiError(404, '조건에 맞는 공개 사진을 찾지 못했습니다.');
      result.sceneImage = match.sceneImage;
      result.imageCredit = match.imageCredit;
    } else if (env.SCENE_AI && input.useImageModel && imageBrief) {
      // A second provider is optional. Its quota or availability must not discard the captions.
      try {
        const slot = await quota.fetch('https://quota.internal/scene', { method: 'POST' });
        if (slot.ok) {
          const image = await generateSceneImage(env.SCENE_AI, imageBrief, request.signal);
          if (image) result.sceneImage = image;
        }
      } catch {
        request.signal.throwIfAborted();
      }
    }
    if (input.includeIllustration && !result.sceneImage && !result.illustration)
      throw new ApiError(502, '장면 이미지를 완성하지 못했습니다. 기기 내 추천을 사용할 수 있습니다.');
    return json(result);
  } catch (error) {
    return json(
      { error: error instanceof ApiError ? error.message : 'AI 서비스를 잠시 사용할 수 없습니다.' },
      error instanceof ApiError ? error.status : 503,
    );
  }
}
export default { fetch: (request, env) => handle(request, env) };
