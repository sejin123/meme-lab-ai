// Connect the actual frontend and Worker handler using a local test-only model response.
// Run with the development server active. Nothing in this file ships in the Pages build.
import { chromium } from 'playwright-core';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { handle } from '../worker/src/index.js';
import { TEMPLATES } from '../js/catalog.js';

const base = process.env.MEME_TEST_URL || 'http://127.0.0.1:4173/';
const origin = new URL(base).origin;
const browser = await chromium.launch({ headless: true, channel: process.env.BROWSER_CHANNEL || 'chrome' });
const ctx = await browser.newContext({ acceptDownloads: true, serviceWorkers: 'block' });
const page = await ctx.newPage();
page.setDefaultTimeout(12000);
const env = {
  GEMINI_API_KEY: 'unit-test-only',
  GEMINI_MODEL: 'gemini-3.1-flash-lite',
  GLOBAL_DAILY_LIMIT: '10',
  ALLOWED_ORIGINS: origin,
  QUOTA: { idFromName: () => 1, get: () => ({ fetch: async () => Response.json({ error: null }) }) },
};
const candidates = TEMPLATES.slice(0, 5).map((m, i) => ({
  ...m,
  title: '계약 검사 ' + (i + 1),
  filter: 'cool',
  filterIntensity: 0.35,
  extraTexts: ['추가 자막'],
  speechBubbles: ['테스트 말풍선'],
  stickers: ['eyes'],
  highlights: ['circle'],
}));
const scene = {
  background: '#FFEDC4',
  paths: [
    { d: 'M95 240 L300 258 L360 215 L150 200 Z', fill: '#F4B842', stroke: '#36281E', strokeWidth: 4 },
    { d: 'M117 226 L296 239 L342 201 L161 189 Z', fill: '#FFFDF9', stroke: '#36281E', strokeWidth: 4 },
    { d: 'M212 182 L299 101 L309 110 L224 194 Z', fill: '#F3785C', stroke: '#36281E', strokeWidth: 3 },
  ],
};
let calls = 0,
  quotaExceeded = false,
  prev = null;
const requestModes = [];
try {
  await page.route('**/js/config.js', (r) =>
    r.fulfill({ contentType: 'text/javascript', body: 'export const WORKER_URL=' + JSON.stringify(origin) }),
  );
  await page.route('**/api/**', async (route) => {
    const req = route.request();
    if (req.method() === 'POST') {
      const payload = req.postDataJSON();
      requestModes.push({ drawing: payload.includeIllustration, photo: Boolean(payload.image) });
    }
    const request = new Request(req.url(), {
      method: req.method(),
      headers: await req.allHeaders(),
      body: req.postData() || undefined,
    });
    const res = await handle(request, env, async (_url, init) => {
      calls++;
      const modelRequest = JSON.parse(init.body);
      prev = JSON.parse(modelRequest.contents[0].parts[0].text).previous;
      if (quotaExceeded) return new Response('', { status: 429 });
      return Response.json({
        candidates: [
          {
            finishReason: 'STOP',
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    analysis: { scene: '계약 검사', visualMood: '로컬 공급자 대역', category: 'student' },
                    ...(modelRequest.generationConfig.responseJsonSchema.properties.illustration ? { illustration: scene } : {}),
                    memes: candidates,
                  }),
                },
              ],
            },
          },
        ],
      });
    });
    await route.fulfill({
      status: res.status,
      headers: Object.fromEntries(res.headers),
      body: await res.text(),
    });
  });
  await page.goto(base);
  await page.waitForSelector('#picks .template-card');
  await page.locator('#prompt').fill('대학생의 과제');
  await page.locator('#generate').click();
  await page.getByRole('button', { name: '기기에서만 추천' }).click();
  await page.waitForSelector('.result-card:nth-child(5) canvas');
  assert.equal(calls, 0);
  assert.equal(await page.locator('#results .mode-label').innerText(), '규칙 기반 추천');
  await page.locator('#generate').click();
  await page.getByRole('button', { name: '동의하고 생성' }).click();
  await page.waitForSelector('#results .mode-label.online');
  assert.equal(calls, 1);
  assert.match(await page.locator('.result-note').innerText(), /입력한 상황으로 그린 그림/);
  assert.deepEqual(
    await page.locator('.result-card h3').allTextContents(),
    candidates.map((m) => m.title),
  );
  const card = page.locator('.result-card').first();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    card.getByRole('button', { name: 'PNG', exact: true }).click(),
  ]);
  assert.match(download.suggestedFilename(), /\.png$/);
  const pixels = await readFile(await download.path());
  const match = await card.locator('canvas').evaluate(async (preview, data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const img = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const ref = document.createElement('canvas');
    ref.width = img.width;
    ref.height = img.height;
    ref.getContext('2d').drawImage(img, 0, 0);
    img.close();
    if (ref.width !== preview.width || ref.height !== preview.height) return false;
    const get = (c) => c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    const a = get(ref),
      b = get(preview);
    return a.every((v, i) => v === b[i]);
  }, pixels.toString('base64'));
  assert.ok(match, '모든 합성 PNG 화소 일치');
  await page.getByLabel('재생성 방식').selectOption('문구만 다시 생성');
  await page.getByRole('button', { name: '재생성', exact: true }).click();
  await page.waitForFunction(() => !document.getElementById('generate').disabled);
  assert.equal(calls, 2);
  assert.equal(prev.title, candidates[0].title);
  await card.getByRole('button', { name: '편집하기' }).click();
  await page.waitForSelector('.ed-canvas');
  const draft = () => page.evaluate(async () => (await import('./js/storage.js')).loadDraft());
  const before = await draft();
  assert.equal(before.generationMode, 'ai');
  assert.equal(before.title, candidates[0].title);
  const renderedScene = await page.evaluate(async (data) => (await import('./js/illustration.js')).renderIllustration(data), scene);
  assert.equal(before.images[0].src === renderedScene, true, '새 그림이 재생성과 편집기에 유지되어야 합니다.');
  assert.equal(before.background, scene.background);
  assert.ok(before.elements.some((l) => l.text === '추가 자막'));
  assert.ok(before.elements.some((l) => l.type === 'bubble' && l.text === '테스트 말풍선'));
  assert.ok(before.elements.some((l) => l.type === 'sticker'));
  assert.equal(before.filter, 'cool');
  await page.locator('[data-nav=home]').click();
  // An uploaded PNG remains the source image; the app requests captions only.
  await page.locator('#photo').setInputFiles({ name: 'drawing.png', mimeType: 'image/png', buffer: pixels });
  await page.waitForSelector('#photos img');
  await page.locator('#generate').click();
  await page.waitForFunction(() => !document.getElementById('generate').disabled && document.querySelector('.result-note')?.textContent.includes('올린 사진'));
  assert.deepEqual(requestModes, [
    { drawing: true, photo: false }, { drawing: false, photo: false }, { drawing: false, photo: true },
  ]);
  await page.locator('#photos button').click();
  quotaExceeded = true;
  await page.locator('#generate').click();
  await page.waitForFunction(
    () => document.querySelector('#results .mode-label')?.textContent === '규칙 기반 추천',
  );
  assert.equal(calls, 4);
  assert.match(await page.locator('.result-note').innerText(), /한도/);
  assert.deepEqual(await draft(), before);
  console.log(
    'PASS: real app consent, 5 structured result canvases, pixel-identical PNG download, selected-card regeneration, applied editor properties, 429 fallback and preservation of the saved draft. Model uses a local test fixture.',
  );
} finally {
  await browser.close();
}
