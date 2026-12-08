import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { handle } from '../src/index.js';
import { callGemini } from '../src/gemini.js';
import { Quota, reserve, reserveScene, quotaDay } from '../src/rate-limit.js';
import { normalizeResponse, validateRequest, readBody } from '../src/validation.js';
import { generateMemes, getAIStatus } from '../../js/ai-client.js';

const origin = 'https://meme.example';
const image = {
  mimeType: 'image/jpeg',
  data: readFileSync(new URL('sample-jpeg.txt', import.meta.url), 'ascii'),
};
const options = {
  GEMINI_API_KEY: 'unit-only',
  GEMINI_MODEL: 'gemini-3.1-flash-lite',
  ALLOWED_ORIGINS: origin,
  GLOBAL_DAILY_LIMIT: '9',
  GLOBAL_MINUTE_LIMIT: '9',
};
const defaultInput = { requestId: '1234567890abcdef', consent: true, text: '과제가 끝나지 않는다' };
function request(body = defaultInput, overrides = {}) {
  return new Request('https://worker.example/api/generate', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    ...overrides,
  });
}
function quotaStore(env) {
  const db = new DatabaseSync(':memory:');
  const sql = {
    exec(statement, ...args) {
      return db.prepare(statement).all(...args);
    },
  };
  let alarm = null;
  const storage = {
    sql,
    getAlarm: async () => alarm,
    setAlarm: async (n) => {
      alarm = n;
    },
    transactionSync(fn) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const r = fn();
        db.exec('COMMIT');
        return r;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
  const obj = new Quota({ storage }, env);
  return {
    storage,
    db,
    QUOTA: { idFromName: () => 1, get: () => ({ fetch: (u, init) => obj.fetch(new Request(u, init)) }) },
  };
}
function upstream(raw) {
  return Response.json({
    candidates: [
      {
        finishReason: 'STOP',
        content: { parts: [{ text: typeof raw === 'string' ? raw : JSON.stringify(raw) }] },
      },
    ],
  });
}
// Test-only transport fixtures cannot be imported by the public frontend or Worker.
const analysis = { scene: '검증용 장면', visualMood: '검증용 색감', category: 'student' };
const fixture = {
  analysis,
  illustration: {
    background: '#FFF7DF',
    paths: [
      { d: 'M0 280 H480 V360 H0 Z', fill: '#CEBB9A', stroke: 'none', strokeWidth: 0 },
      { d: 'M140 150 q60 -40 100 0 t80 0 v95 h-180 z', fill: '#A9D6B4', stroke: '#252129', strokeWidth: 3 },
      { d: 'M175 165 A12 8 0 0 1 199 165', fill: 'none', stroke: '#252129', strokeWidth: 4 },
    ],
  },
  memes: ['classic', 'pov', 'variety', 'thought', 'reaction'].map((style, i) => ({
    title: '검증' + i,
    topText: '위' + i,
    bottomText: '아래' + i,
    style,
    category: 'student',
    layout: 'single',
    aspectRatio: '1:1',
    baseImageId: 'original-01',
    extraTexts: [],
    speechBubbles: [],
    filter: 'original',
    filterIntensity: 0,
    textColor: '#FFFFFF',
    strokeColor: '#181818',
    textPosition: { x: 0.5, y: 0.15 },
    stickers: [],
    highlights: [],
    caption: '테스트 게시글',
    hashtags: ['검증'],
    reason: '단위 테스트에서만 사용',
  })),
};
const compactFixture = {
  analysis,
  illustration: fixture.illustration,
  jokes: fixture.memes.map(({ title, topText, bottomText, caption, hashtags }, i) => ({
    angle: '검증용 장면과 농담의 관계 ' + i, title, topText, bottomText, caption, hashtags,
  })),
};
function setup(env = {}) {
  const settings = { ...options, ...env };
  const { storage, db, QUOTA } = quotaStore(settings);
  return { storage, db, env: { ...settings, QUOTA } };
}
test('status, disabled keys, limits and paid/unreviewed models fail closed; no key or prompt in public status', async () => {
  for (const extra of [
    {},
    { GEMINI_API_KEY: '' },
    { GEMINI_MODEL: 'other' },
    { GLOBAL_DAILY_LIMIT: '0' },
    { TURNSTILE_SITE_KEY: 'public-only' },
  ]) {
    const { env, db } = setup(extra);
    const resp = await handle(
      new Request('https://worker.example/api/status', { headers: { Origin: origin } }),
      env,
    );
    assert.equal(resp.status, 200);
    assert.equal(resp.headers.get('Cache-Control'), 'no-store');
    const raw = await resp.text();
    assert.equal(raw.includes('unit-only'), false);
    const status = JSON.parse(raw);
    assert.deepEqual(Object.keys(status).sort(), ['available', 'message', 'turnstileSiteKey']);
    assert.equal(status.available, Object.keys(extra).length === 0);
    if (!status.available) assert.equal((await handle(request(), env)).status, 503);
    db.close();
  }
});
test('Origin, method, path, content type, consent and request body validation', async () => {
  const { env, db } = setup();
  for (const [req, status] of [
    [request(defaultInput, { headers: { Origin: 'https://unlisted.example' } }), 403],
    [request(defaultInput, { headers: {} }), 403],
    [new Request('https://worker.example/api/generate', { headers: { Origin: origin } }), 405],
    [new Request('https://worker.example/no'), 404],
    [request(defaultInput, { headers: { Origin: origin } }), 415],
    [request({ ...defaultInput, consent: false }), 400],
    [request({ ...defaultInput, text: '  ' }), 400],
    [request({ ...defaultInput, text: '가'.repeat(1001) }), 400],
    [request({ ...defaultInput, intensity: 99 }), 400],
    [request(defaultInput, { body: '{' }), 400],
    [request({ ...defaultInput, image: { mimeType: 'image/jpeg', data: 'data:text/plain,err' } }), 400],
    [request({ ...defaultInput, image: { mimeType: 'image/jpeg', data: 'A'.repeat(3_000_000) } }), 413],
  ])
    assert.equal((await handle(req, env)).status, status);
  const pre = await handle(
    new Request('https://worker.example/api/generate', {
      method: 'OPTIONS',
      headers: { Origin: origin, 'Access-Control-Request-Method': 'POST' },
    }),
    env,
  );
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('Access-Control-Allow-Origin'), origin);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM requests').get().n, 0);
  db.close();
});
test('lying Content-Length and oversize stream are rejected', async () => {
  await assert.rejects(readBody(request(defaultInput, { headers: { 'Content-Length': '3000000' } })), {
    status: 413,
  });
  await assert.rejects(readBody(request(defaultInput, { body: 'x'.repeat(3_000_000) })), { status: 413 });
});
test('one MINIMAL request provides five suggestions with drawing detail chosen for the renderer', async () => {
  const previous = fixture.memes[0];
  const cases = [
    [{ text: '새 그림' }, true],
    [{ text: '이미지 모델로 새 그림', useImageModel: true }, true],
    [{ text: '', image }, false],
    [{ text: '이미지와 문구', image, includeIllustration: true }, false],
    [{ text: '게시글 자막', includeIllustration: false }, false],
    [{ text: '내 그림 재사용', previous }, false],
    [{ text: '규칙 시안에 새 그림', previous, includeIllustration: true }, true],
  ];
  for (const [spec, draw] of cases) {
    const { env, db } = setup({ SCENE_AI: { run() { assert.fail('fixture has no image brief'); } } });
    let calls = 0;
    const res = await handle(request({ ...defaultInput, ...spec }), env, async (url, init) => {
      calls++;
      assert.ok(url.endsWith('/gemini-3.1-flash-lite:generateContent'));
      assert.ok(!url.includes('unit-only'));
      assert.equal(init.headers['x-goog-api-key'], 'unit-only');
      const payload = JSON.parse(init.body);
      assert.equal(payload.generationConfig.responseMimeType, 'application/json');
      assert.equal(payload.generationConfig.thinkingConfig.thinkingLevel, 'MINIMAL');
      assert.equal(payload.generationConfig.candidateCount, 1);
      const prompt = payload.systemInstruction.parts[0].text;
      assert.equal(prompt.includes('5~9개'), draw && !!spec.useImageModel);
      assert.equal(prompt.includes('10~16개'), draw && !spec.useImageModel);
      const schema = payload.generationConfig.responseJsonSchema;
      assert.equal(schema.required.includes('illustration'), draw);
      assert.equal(schema.required.includes('imageBrief'), draw);
      if (!draw) assert.equal(schema.properties.memes.minItems, 5);
      else {
        assert.doesNotMatch(JSON.stringify(schema), /"(minItems|maxItems|enum|minimum|maximum)":/);
        assert.deepEqual(schema.properties.illustration.properties.paths.items.required, ['d', 'fill', 'stroke', 'strokeWidth']);
        if (spec.useImageModel) {
          assert.deepEqual(schema.propertyOrdering, ['jokes', 'analysis', 'imageBrief', 'illustration']);
          assert.deepEqual(schema.properties.jokes.items.propertyOrdering, ['angle', 'topText', 'bottomText', 'title', 'caption', 'hashtags']);
          assert.equal(schema.properties.memes, undefined);
        } else {
          assert.deepEqual(Object.keys(schema.properties.memes.items.properties).sort(), Object.keys(fixture.memes[0]).sort());
        }
      }
      assert.equal(JSON.parse(payload.contents[0].parts[0].text).text, spec.text);
      assert.equal(payload.contents[0].parts.length, spec.image ? 2 : 1);
      if (spec.image) assert.deepEqual(payload.contents[0].parts[1].inlineData, image);
      return upstream(spec.useImageModel ? compactFixture : fixture);
    });
    assert.equal(res.status, 200);
    assert.equal(calls, 1);
    const result = await res.json();
    assert.equal(result.memes.length, 5);
    assert.equal(result.generationMode, 'ai');
    assert.deepEqual(result.illustration, draw ? fixture.illustration : undefined);
    if (spec.useImageModel) {
      assert.deepEqual(result.memes.map(m => m.style), ['classic', 'pov', 'variety', 'thought', 'reaction']);
      for (const [i, m] of result.memes.entries()) {
        assert.deepEqual(Object.keys(m).sort(), Object.keys(fixture.memes[0]).sort());
        assert.equal(m.topText, compactFixture.jokes[i].topText);
        assert.equal(m.bottomText, compactFixture.jokes[i].bottomText);
        assert.equal(m.reason, compactFixture.jokes[i].angle);
        assert.equal(m.category, analysis.category);
        assert.equal(m.layout, 'single');
        assert.equal(m.filter, 'original');
        assert.equal(m.filterIntensity, 0);
        assert.equal(m.textColor, '#FFFFFF');
        assert.equal(m.strokeColor, '#181818');
        assert.deepEqual([m.extraTexts, m.speechBubbles, m.stickers, m.highlights], [[], [], [], []]);
      }
      assert.equal(result.jokes, undefined);
    }
    db.close();
  }
});
test('compact jokes reject missing copy, duplicates relabeled with another angle, and wrong counts', () => {
  const base = compactFixture.jokes;
  for (const jokes of [
    base.slice(1), [...base, base[0]], [{ ...base[0], angle: '' }, ...base.slice(1)],
    [{ ...base[0], topText: '', bottomText: '' }, ...base.slice(1)],
    [base[0], { ...base[1], topText: '', bottomText: base[0].topText + ' ' + base[0].bottomText + '!' }, ...base.slice(2)],
  ]) assert.throws(() => normalizeResponse({ ...compactFixture, jokes }, { scene: 'image' }), { status: 502 });
  assert.throws(() => normalizeResponse(compactFixture, { scene: 'vector' }), { status: 502 });
  const same = base.map(j => ({ ...j, topText: '사용자가 유지할 문구', bottomText: '' }));
  assert.equal(normalizeResponse({ ...compactFixture, jokes: same }, { scene: 'image', keepCopy: true }).memes.length, 5);
});
const searchFixture = {
  jokes: compactFixture.jokes, analysis,
  searchQueries: ['sleepy cat keyboard', 'sleepy cat'],
};
test('fresh internet search returns credited pixels and five full cards without a drawing or image reservation', async () => {
  const { env, db } = setup({ SCENE_AI: { run() { assert.fail('search must not generate an image'); } } });
  const photo = readFileSync(new URL('../../examples/meme-01.png', import.meta.url));
  const hosts = [];
  const original = 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Sleepy_cat_keyboard.png';
  const thumb = 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Sleepy_cat_keyboard.png/960px-Sleepy_cat_keyboard.png';
  const source = 'https://commons.wikimedia.org/wiki/File:Sleepy_cat_keyboard.png';
  const title = 'File:Sleepy cat keyboard.png';
  const res = await handle(request({ ...defaultInput, visualMode: 'search', useImageModel: true, includeIllustration: true }), env, (url, init) => {
    const target = new URL(url);
    hosts.push(target.hostname);
    if (target.hostname === 'generativelanguage.googleapis.com') {
      const payload = JSON.parse(init.body);
      assert.deepEqual(payload.generationConfig.responseJsonSchema.required, ['jokes', 'analysis', 'searchQueries']);
      assert.equal(payload.generationConfig.candidateCount, 1);
      assert.doesNotMatch(payload.systemInstruction.parts[0].text, /imageBrief|\bFLUX\b/);
      return upstream({ ...searchFixture, imageBrief: 'internal-only', illustration: fixture.illustration });
    }
    if (target.hostname === 'commons.wikimedia.org') {
      assert.match(target.searchParams.get('gsrsearch'), /sleepy cat keyboard/);
      return Response.json({ query: { pages: [{ pageid: 7, ns: 6, index: 1, title, imageinfo: [{
        url: original, width: 1080, height: 1080, mime: 'image/png', thumburl: thumb, thumbmime: 'image/png', thumbwidth: 960, thumbheight: 960,
        descriptionurl: source, extmetadata: { License: { value: 'cc0' }, LicenseShortName: { value: 'CC0' }, Artist: { value: 'Example' }, Restrictions: { value: '' } },
      }] }] } });
    }
    assert.equal(target.href, thumb);
    return new Response(photo, { headers: { 'Content-Type': 'image/png' } });
  });
  const result = await res.json();
  assert.equal(res.status, 200, result.error);
  assert.deepEqual(hosts, ['generativelanguage.googleapis.com', 'commons.wikimedia.org', 'upload.wikimedia.org']);
  assert.match(result.sceneImage, /^data:image\/png;base64,/);
  assert.equal(result.imageCredit.sourceUrl, source);
  assert.equal(result.imageCredit.provider, 'Wikimedia Commons');
  assert.equal(result.memes.length, 5);
  assert.deepEqual(Object.keys(result.memes[0]).sort(), Object.keys(fixture.memes[0]).sort());
  for (const key of ['searchQueries', 'imageBrief', 'illustration', 'jokes']) assert.equal(result[key], undefined);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM scene_daily').get().n, 0);
  db.close();
});
test('search rejects unsafe or missing queries before external lookup and reports no match without drawing', async () => {
  const { env, db } = setup({ SCENE_AI: { run() { assert.fail('no fallback to drawing'); } } });
  for (const queries of [undefined, ['sleepy cat'], ['sleepy cat', 'cat@example.com'], ['cat', 'cat'], ['cat', 'https://example.com']]) {
    assert.throws(() => normalizeResponse({ ...searchFixture, searchQueries: queries }, { scene: 'search' }), { status: 502 });
  }
  let modelCalls = 0, lookups = 0;
  const response = await handle(request({ ...defaultInput, visualMode: 'search', useImageModel: true }), env, (url) => {
    const { hostname } = new URL(url);
    if (hostname === 'generativelanguage.googleapis.com') {
      modelCalls++;
      return upstream(searchFixture);
    }
    assert.equal(hostname, 'commons.wikimedia.org');
    lookups++;
    return Response.json({ batchcomplete: true, query: { pages: [] } });
  });
  assert.equal(response.status, 404);
  assert.deepEqual([modelCalls, lookups], [1, 2]);
  const failure = await response.json();
  assert.deepEqual(Object.keys(failure), ['error']);
  assert.doesNotMatch(failure.error, /sleepy|keyboard/);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM scene_daily').get().n, 0);
  db.close();
});
test('upload and reuse bypass search and FLUX, and older requests default to drawing', async () => {
  assert.equal(validateRequest(defaultInput).visualMode, 'draw');
  assert.throws(() => validateRequest({ ...defaultInput, visualMode: 'other' }), { status: 400 });
  for (const spec of [
    { image }, { includeIllustration: false },
    { previous: fixture.memes[0], instruction: '문구만 다시 생성' },
    { previous: fixture.memes[0], instruction: '스타일만 다시 생성' },
  ]) {
    const { env, db } = setup({ SCENE_AI: { run() { assert.fail('unexpected image call'); } } });
    let calls = 0;
    const res = await handle(request({ ...defaultInput, visualMode: 'search', useImageModel: true, ...spec }), env, (url, init) => {
      assert.equal(new URL(url).hostname, 'generativelanguage.googleapis.com');
      assert.deepEqual(JSON.parse(init.body).generationConfig.responseJsonSchema.required, ['analysis', 'memes']);
      calls++;
      return upstream({ ...fixture, searchQueries: searchFixture.searchQueries });
    });
    assert.equal(res.status, 200);
    assert.equal(calls, 1);
    const result = await res.json();
    for (const key of ['searchQueries', 'sceneImage', 'imageCredit', 'illustration']) assert.equal(result[key], undefined);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM scene_daily').get().n, 0);
    db.close();
  }
});
test('only requests for new drawings receive the extended Gemini deadline', async (t) => {
  const deadlines = [];
  t.mock.method(AbortSignal, 'timeout', ms => {
    deadlines.push(ms);
    return new AbortController().signal;
  });
  for (const extra of [{}, { useImageModel: true }, { image }, { includeIllustration: false }]) {
    const input = validateRequest({ ...defaultInput, ...extra });
    await callGemini(options, input, undefined, () => upstream(fixture));
  }
  assert.deepEqual(deadlines, [43_000, 43_000, 30_000, 30_000]);
});
test('a plain English image brief is optional and independent of vector validation', () => {
  const imageBrief = 'A detailed editorial illustration of a baker reaching for a rolling lemon as it tips over the edge of a flour-covered worktop. One open hand touches the lemon, while the other holds a wobbling bowl. Soft window light, with clear space above.';
  assert.equal(normalizeResponse({ ...fixture, imageBrief }, { scene: 'vector' }).imageBrief, imageBrief);
  assert.equal(normalizeResponse({ ...fixture, illustration: undefined, imageBrief }).imageBrief, imageBrief);
  for (const usable of [imageBrief.split('.')[0], imageBrief.repeat(4)]) {
    assert.equal(normalizeResponse({ ...fixture, imageBrief: usable }).imageBrief, usable);
  }
  for (const invalid of [undefined, [], 'too short', '글자'.repeat(110), imageBrief.repeat(8), imageBrief + ' https://example.com']) {
    const result = normalizeResponse({ ...fixture, imageBrief: invalid }, { scene: 'vector' });
    assert.equal(result.imageBrief, undefined);
    assert.deepEqual(result.illustration, fixture.illustration);
  }
});
test('only an opted-in, bound image model can use a valid brief after vector rejection', async () => {
  const imageBrief = 'An editorial illustration of a baker leaning over the worktop and catching a lemon just as it rolls off the edge.';
  const raw = { ...fixture, imageBrief, illustration: { ...fixture.illustration, paths: [{ d: '<svg/>' }] } };
  const binding = { run() { assert.fail('Gemini response normalization must not call the image model'); } };
  const { env, db } = setup();
  const generate = (useImageModel, SCENE_AI, response) =>
    callGemini({ ...env, SCENE_AI }, validateRequest({ ...defaultInput, useImageModel }), undefined, () => upstream(response));
  for (const illustration of [undefined, raw.illustration]) {
    const result = await generate(true, binding, { ...raw, illustration });
    assert.equal(result.imageBrief, imageBrief);
    assert.equal(result.illustration, undefined);
    assert.equal(result.memes.length, 5);
  }
  for (const [optedIn, configured, response] of [
    [false, binding, raw], [true, undefined, raw], [true, {}, raw],
    [true, binding, { ...raw, imageBrief: '' }], [true, binding, { ...raw, memes: [] }],
  ]) await assert.rejects(generate(optedIn, configured, response), { status: 502 });
  db.close();
});
test('illustrated result still enforces five designs locally and reports a provider schema refusal without exposing details', async () => {
  const { env, db } = setup();
  for (const count of [4, 6]) {
    const raw = { ...fixture, memes: Array.from({ length: count }, (_, i) => ({ ...fixture.memes[0], topText: '검사' + i })) };
    await assert.rejects(callGemini(env, validateRequest(defaultInput), undefined, () => upstream(raw)), { status: 502 });
  }
  const refusal = () => Response.json({ error: { status: 'INVALID_ARGUMENT', message: 'schema has too many states for serving: private detail' } }, { status: 400 });
  await assert.rejects(callGemini(env, validateRequest(defaultInput), undefined, refusal), (e) => e.status === 502 && e.message.includes('복잡도') && !e.message.includes('private'));
  db.close();
});
test('drawing requests validate the option, omit raw XML, and fail atomically on invalid model art', async () => {
  assert.throws(() => validateRequest({ ...defaultInput, includeIllustration: 'true' }), { status: 400 });
  const previous = fixture.memes[0];
  const draw = (spec) => validateRequest({ ...defaultInput, ...spec }).includeIllustration;
  assert.equal(draw({ previous }), false);
  assert.equal(draw({ previous, includeIllustration: true }), true);
  assert.equal(draw({ image, includeIllustration: true }), false);
  assert.equal(draw({ includeIllustration: false }), false);
  const { env, db } = setup();
  for (const art of [null, '<svg/>', { ...fixture.illustration, paths: [
    ...fixture.illustration.paths, { d: 'M0 0L8 8', fill: 'url(https://invalid.example)', stroke: 'none', strokeWidth: 0 },
  ] }]) {
    let calls = 0;
    await assert.rejects(callGemini(env, validateRequest(defaultInput), undefined, () => {
      calls++;
      return upstream({ ...fixture, illustration: art });
    }), { status: 502 });
    assert.equal(calls, 1);
  }
  db.close();
});
test('image size, metadata and dimension checks reject changed JPEG', () => {
  const bytes = Buffer.from(image.data, 'base64');
  const exif = Buffer.concat([
    bytes.subarray(0, 2),
    Buffer.from([255, 225, 0, 4, 69, 88]),
    bytes.subarray(2),
  ]);
  assert.throws(
    () => validateRequest({ ...defaultInput, image: { ...image, data: exif.toString('base64') } }),
    { status: 400 },
  );
  const frame = bytes.indexOf(Buffer.from([255, 192]));
  assert.ok(frame > 0);
  bytes.writeUInt16BE(1025, frame + 7);
  assert.throws(
    () => validateRequest({ ...defaultInput, image: { ...image, data: bytes.toString('base64') } }),
    { status: 413 },
  );
});
test('malformed JSON, missing fields, duplicate cards, safety block, upstream 429 and network failure', async () => {
  const replies = [
    [() => upstream('oops'), 502],
    [() => upstream({ analysis, memes: [] }), 502],
    [() => upstream({ analysis, memes: Array(5).fill(fixture.memes[0]) }), 502],
    [() => Response.json({ candidates: [{ finishReason: 'SAFETY' }] }), 502],
    [() => new Response('', { status: 429 }), 429],
    [() => new Response('', { status: 403 }), 503],
    [
      () => {
        throw new TypeError('private upstream detail');
      },
      502,
    ],
  ];
  for (const [reply, status] of replies) {
    const { env, db } = setup();
    const res = await handle(request(), env, reply);
    assert.equal(res.status, status);
    assert.ok(!(await res.text()).includes('private upstream detail'));
    db.close();
  }
});
test('unknown enums, coordinates and colors are safely normalized', async () => {
  const { env, db } = setup(),
    bad = structuredClone(fixture);
  Object.assign(bad.memes[0], {
    style: 'unsupported',
    filter: 'unsupported',
    baseImageId: 'https://example.com',
    layout: 'unsupported',
    textColor: 'url(...)',
    filterIntensity: 20,
    textPosition: { x: -9, y: 7 },
    stickers: ['unlisted', 'eyes'],
    highlights: ['javascript:'],
  });
  const res = await handle(request(), env, () => upstream(bad));
  assert.equal(res.status, 200);
  const [m] = (await res.json()).memes;
  assert.equal(m.style, 'classic');
  assert.equal(m.filter, 'original');
  assert.equal(m.layout, 'single');
  assert.equal(m.baseImageId, 'original-01');
  assert.equal(m.textColor, '#FFFFFF');
  assert.equal(m.filterIntensity, 1);
  assert.deepEqual(m.textPosition, { x: 0, y: 1 });
  assert.deepEqual(m.stickers, ['eyes']);
  assert.deepEqual(m.highlights, []);
  db.close();
});
test('regeneration preserves the selected copy or design', async () => {
  for (const instruction of ['문구만 다시 생성', '스타일만 다시 생성']) {
    const { env, db } = setup(),
      previous = { ...fixture.memes[0], topText: '고정 문구', filter: 'cool' };
    const res = await handle(request({ ...defaultInput, instruction, previous }), env, (_url, req) => {
      const apiRequest = JSON.parse(req.body);
      assert.equal(apiRequest.generationConfig.responseJsonSchema.required.includes('illustration'), false);
      const payload = JSON.parse(apiRequest.contents[0].parts[0].text);
      assert.equal(payload.previous.topText, '고정 문구');
      assert.equal(payload.instruction, instruction);
      return upstream(fixture);
    });
    assert.equal(res.status, 200);
    const result = await res.json();
    assert.equal(result.illustration, undefined);
    const memes = result.memes;
    assert.ok(
      memes.every((m) =>
        instruction === '문구만 다시 생성' ? m.filter === 'cool' : m.topText === '고정 문구',
      ),
    );
    db.close();
  }
});
test('timeout aborts upstream and returns 504', async () => {
  const { env, db } = setup(),
    keepAlive = setTimeout(() => {}, 100);
  try {
    await assert.rejects(
      callGemini(
        env,
        validateRequest(defaultInput),
        undefined,
        (_, init) =>
          new Promise((_, reject) => {
            init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true });
          }),
        10,
      ),
      { status: 504 },
    );
  } finally {
    clearTimeout(keepAlive);
    db.close();
  }
});
test('strict SQL reservations enforce personal, duplicate, global, cooldown, rolling minute limits and Pacific day rollover', () => {
  const { storage, db, env } = setup({
    GLOBAL_DAILY_LIMIT: '3',
    CLIENT_DAILY_LIMIT: '2',
    GLOBAL_MINUTE_LIMIT: '2',
  });
  const now = Date.parse('2026-12-07T18:00:00Z');
  assert.equal(reserve(storage, env, 'a', 'first', now), null);
  assert.match(reserve(storage, env, 'a', 'first', now + 6000), /같은 요청/);
  assert.match(reserve(storage, env, 'a', 'second', now + 4999), /연속/);
  assert.equal(reserve(storage, env, 'a', 'second', now + 5000), null);
  assert.match(reserve(storage, env, 'b', 'third', now + 5500), /분당/);
  assert.match(reserve(storage, env, 'a', 'third', now + 61_000), /이 연결/);
  assert.equal(reserve(storage, env, 'b', 'third', now + 61_000), null);
  assert.match(reserve(storage, env, 'c', 'fourth', now + 62_000), /서비스/);
  assert.equal(reserve(storage, env, 'a', 'first', now + 86_400_000), null);
  assert.notEqual(quotaDay(Date.parse('2026-03-09T06:59:59Z')), quotaDay(Date.parse('2026-03-09T07:00:00Z')));
  db.close();
});
test('concurrent accepted origins and arbitrary client budget fields cannot spend past global cap; raw inputs not persisted', async () => {
  const { env, db } = setup({ GLOBAL_DAILY_LIMIT: '2' });
  let calls = 0;
  const run = (i) =>
    handle(
      request(
        { ...defaultInput, requestId: 'approved-request-' + i, remaining: 100 },
        {
          headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': '192.0.2.' + i },
        },
      ),
      env,
      () => {
        calls++;
        return upstream(fixture);
      },
    );
  const responses = await Promise.all(Array.from({ length: 8 }, (_, i) => run(i)));
  assert.equal(calls, 2);
  assert.equal(responses.filter((r) => r.status === 429).length, 6);
  const rows = JSON.stringify(db.prepare('SELECT * FROM requests').all());
  assert.ok(!rows.includes('192.0.2.') && !rows.includes(defaultInput.text));
  db.close();
});
test('Turnstile rejects absent token, wrong action and wrong hostname before reserving a call', async () => {
  const { env, db } = setup({ TURNSTILE_SITE_KEY: 'public-unit', TURNSTILE_SECRET_KEY: 'private-unit' });
  assert.equal((await handle(request(), env)).status, 400);
  for (const answer of [
    { success: true, action: 'wrong', hostname: 'meme.example' },
    { success: true, action: 'generate', hostname: 'other.example' },
  ]) {
    assert.equal(
      (await handle(request({ ...defaultInput, turnstileToken: 'test' }), env, () => Response.json(answer)))
        .status,
      400,
    );
  }
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM requests').get().n, 0);
  db.close();
});

test('the image budget rolls over at UTC midnight and never accepts an unbounded configuration', () => {
  const { db, storage } = setup();
  const now = Date.parse('2026-12-08T23:59:59Z');
  for (const limit of [undefined, '0', '101', 'many'])
    assert.equal(reserveScene(storage, { SCENE_DAILY_LIMIT: limit }, now), false);
  const budget = { SCENE_DAILY_LIMIT: '1' };
  assert.equal(reserveScene(storage, budget, now), true);
  assert.equal(reserveScene(storage, budget, now), false);
  assert.equal(reserveScene(storage, budget, now + 1000), true);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM scene_daily').get().n, 1);
  db.close();
});

test('send one private brief for a new text scene only, preserve vectors when image quota is exhausted', async () => {
  const brief = 'Editorial illustration of a sleepy baker reaching for a rolling lemon before it falls from the flour-covered worktop. The fingertips just touch the lemon, and a wide mixing bowl tilts towards the window.';
  const prompts = [];
  const { env, db } = setup({
    SCENE_DAILY_LIMIT: '1',
    SCENE_AI: { async run(_model, { prompt }) { prompts.push(prompt); return { image: image.data }; } },
  });
  const inputs = [
    { useImageModel: true, image },
    {},
    { useImageModel: true, includeIllustration: false },
    { useImageModel: true, includeIllustration: true },
    { useImageModel: true, includeIllustration: true },
  ];
  for (const [i, options] of inputs.entries()) {
    const req = request({ ...defaultInput, ...options, requestId: 'scene-regression-' + i }, {
      headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': '192.0.2.' + i },
    });
    const res = await handle(req, env, () => upstream({ ...fixture, imageBrief: brief }));
    assert.equal(res.status, 200);
    const result = await res.json();
    assert.equal(result.sceneImage, i === 3 ? 'data:image/jpeg;base64,' + image.data : undefined);
    assert.equal(result.imageBrief, undefined);
    if (i === 4) assert.ok(result.illustration);
  }
  assert.deepEqual(prompts, [brief]);
  db.close();
});
test('unconfigured frontend and refusal of external transmission make zero fetches', async () => {
  const orig = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = () => {
    calls++;
    throw new Error();
  };
  try {
    assert.equal((await getAIStatus()).available, false);
    await assert.rejects(generateMemes({ text: '입력', consent: false }), { status: 400 });
    await assert.rejects(generateMemes({ text: '입력', consent: true }), { status: 503 });
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = orig;
  }
});
