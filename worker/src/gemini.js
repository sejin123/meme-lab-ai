import {
  comedyResponseSchema, drawingPrompt, illustratedResponseSchema, imageComedyPrompt,
  responseSchema, searchComedyPrompt, searchResponseSchema, systemPrompt,
} from './prompt.js';
import { ApiError, normalizeResponse } from './validation.js';

const copyKeys = ['title', 'topText', 'bottomText', 'extraTexts', 'speechBubbles', 'caption', 'hashtags'];
const designKeys = [
  'style',
  'layout',
  'aspectRatio',
  'baseImageId',
  'filter',
  'filterIntensity',
  'textColor',
  'strokeColor',
  'textPosition',
  'stickers',
  'highlights',
];
export async function callGemini(env, input, signal, fetcher = fetch, timeout) {
  const { image, text, humor, category, intensity, aspectRatio, instruction, previous } = input;
  const newScene = !image && (input.includeIllustration ?? !previous);
  const timer = AbortSignal.timeout(timeout ?? (newScene ? 43_000 : 30_000));
  const requestSignal = signal ? AbortSignal.any([signal, timer]) : timer;
  let prompt = systemPrompt;
  let schema = responseSchema;
  let scene = 'none';
  if (newScene && input.visualMode === 'search') {
    scene = 'search';
    prompt = searchComedyPrompt;
    schema = searchResponseSchema;
  } else if (newScene && input.useImageModel === true && typeof env.SCENE_AI?.run === 'function') {
    scene = 'image';
    prompt = imageComedyPrompt;
    schema = comedyResponseSchema;
  } else if (newScene) {
    scene = 'vector';
    prompt += '\n' + drawingPrompt;
    schema = illustratedResponseSchema;
  }
  const parts = [
    { text: JSON.stringify({ text, humor, category, intensity, aspectRatio, instruction, previous }) },
  ];
  if (image) parts.push({ inlineData: image });
  try {
    const response = await fetcher(
      'https://generativelanguage.googleapis.com/v1beta/models/' + env.GEMINI_MODEL + ':generateContent',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
        redirect: 'manual',
        signal: requestSignal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: prompt }] },
          contents: [{ role: 'user', parts }],
          generationConfig: {
            candidateCount: 1,
            maxOutputTokens: 8000,
            responseMimeType: 'application/json',
            responseJsonSchema: schema,
            thinkingConfig: { thinkingLevel: 'MINIMAL' },
          },
          safetySettings: [
            'HARM_CATEGORY_HARASSMENT',
            'HARM_CATEGORY_HATE_SPEECH',
            'HARM_CATEGORY_DANGEROUS_CONTENT',
            'HARM_CATEGORY_SEXUALLY_EXPLICIT',
          ].map((category) => ({ category, threshold: 'BLOCK_MEDIUM_AND_ABOVE' })),
        }),
      },
    );
    if (response.status === 429)
      throw new ApiError(429, 'Gemini 무료 한도에 도달했습니다. 규칙 기반 추천을 사용할 수 있습니다.');
    if ([401, 403, 404].includes(response.status))
      throw new ApiError(503, '무료 AI 모델 또는 서비스 설정을 확인해 주세요.');
    if (response.status === 400) {
      const details = await response.json().catch(() => null);
      if (details?.error?.status === 'INVALID_ARGUMENT' && /too many states/i.test(details.error.message))
        throw new ApiError(502, 'Gemini가 응답 형식의 복잡도 제한으로 생성을 거부했습니다. 기기 내 추천을 사용합니다.');
    }
    if (!response.ok) throw new ApiError(502, 'AI 서비스에서 요청을 처리하지 못했습니다.');
    const body = await response.json();
    const candidate = body.candidates?.[0];
    if (candidate?.finishReason !== 'STOP')
      throw new ApiError(
        502,
        'AI가 완성된 시안을 제공하지 않았습니다. 문구를 바꾸거나 규칙 기반 추천을 이용해 주세요.',
      );
    const result = normalizeResponse(
      JSON.parse(
        candidate.content.parts
          .filter((p) => !p.thought)
          .map((p) => p.text ?? '')
          .join(''),
      ),
      { scene, keepCopy: Boolean(previous && instruction === '스타일만 다시 생성') },
    );
    for (const meme of result.memes) {
      meme.aspectRatio = aspectRatio;
      if (previous && instruction === '문구만 다시 생성') for (const k of designKeys) meme[k] = previous[k];
      if (previous && instruction === '스타일만 다시 생성') for (const k of copyKeys) meme[k] = previous[k];
    }
    // After selective regeneration, visually identical suggestions must not be presented as distinct.
    const visual = result.memes.map((m) =>
      JSON.stringify(
        [...designKeys, 'topText', 'bottomText', 'extraTexts', 'speechBubbles'].map((k) => m[k]),
      ),
    );
    if (new Set(visual).size !== 5) throw new ApiError(502, '서로 다른 시안 5개를 받지 못했습니다.');
    return result;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (requestSignal.aborted) throw new ApiError(504, 'AI 요청이 취소되었거나 응답 시간이 초과되었습니다.');
    throw new ApiError(502, 'AI 응답을 읽을 수 없습니다. 규칙 기반 추천을 사용할 수 있습니다.');
  }
}
