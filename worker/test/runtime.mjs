// Local workerd + SQLite integration check. No Google account, secrets or external model calls.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

const origin = 'https://meme.example';
let attempts = 0;
const runtime = new Miniflare(
  convertV4MiniflareOptions({
    modulesRoot: fileURLToPath(new URL('../../', import.meta.url)),
    modules: ['../src/index', '../src/rate-limit', '../src/validation', '../src/prompt', '../src/gemini', '../src/scene-image', '../src/internet-image', '../../js/scene-art'].map((name) => {
      const file = new URL(name + '.js', import.meta.url);
      return { type: 'ESModule', path: fileURLToPath(file), contents: readFileSync(file, 'utf8') };
    }),
    compatibilityDate: '2026-11-17',
    durableObjects: { QUOTA: { className: 'Quota', useSQLite: true } },
    bindings: {
      GEMINI_API_KEY: 'local-runtime-fixture',
      GEMINI_MODEL: 'gemini-3.1-flash-lite',
      ALLOWED_ORIGINS: origin,
      GLOBAL_DAILY_LIMIT: '2',
      GLOBAL_MINUTE_LIMIT: '2',
    },
    outboundService: async (request) => {
      assert.equal(new URL(request.url).hostname, 'generativelanguage.googleapis.com');
      attempts++;
      return new Response('', { status: 429 });
    },
  }),
);
try {
  const status = await runtime.dispatchFetch('https://worker.example/api/status', {
    headers: { Origin: origin },
  });
  assert.equal((await status.json()).available, true);
  for (let i = 0; i < 3; i++) {
    const res = await runtime.dispatchFetch('https://worker.example/api/generate', {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': '192.0.2.' + i },
      body: JSON.stringify({ text: '작업실 테스트', consent: true, requestId: 'worker-local-runtime-' + i }),
    });
    const result = await res.json();
    assert.equal(res.status, 429, JSON.stringify(result));
    assert.match(result.error, i < 2 ? /Gemini/ : /서비스의 오늘/);
  }
  assert.equal(attempts, 2);
  console.log(
    'PASS: workerd handles requests, records two SQLite Durable Object reservations and blocks the third before contacting the upstream stub.',
  );
} finally {
  await runtime.dispose();
}
