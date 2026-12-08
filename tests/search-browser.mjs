// The browser receives local fixtures for all Worker requests, including photos and source links.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { TEMPLATES } from '../js/catalog.js';

const base = process.env.MEME_TEST_URL || 'http://127.0.0.1:4173/';
const origin = new URL(base).origin;
const browser = await chromium.launch({ headless: true, channel: process.env.BROWSER_CHANNEL || 'chrome' });
const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 320, height: 700 } });
const page = await context.newPage();
const source = {
  provider: 'Wikimedia Commons', title: 'Yawning cat', author: 'Test photographer',
  sourceUrl: 'https://commons.wikimedia.org/wiki/File:Yawning_cat.jpg',
  license: 'CC0', licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
};
const calls = [];
const external = [];
const errors = [];
let photo, responseMode = 'ok';
const next = page.getByRole('button', { name: '재생성', exact: true });
const finished = () => page.waitForFunction(() => !document.querySelector('#generate').disabled);
async function reroll(action) {
  await page.getByLabel('재생성 방식').selectOption(action);
  await next.click();
  await finished();
}
function assertPayload({ visualMode, scene, image }) {
  const p = calls.at(-1);
  assert.equal(p.visualMode, visualMode);
  assert.equal(p.includeIllustration, scene);
  assert.equal(p.useImageModel, false);
  assert.equal(Boolean(p.image), image);
}
try {
  page.on('pageerror', (err) => errors.push(err.message));
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) {
      external.push(url.origin);
      return route.abort();
    }
    if (url.pathname.endsWith('/js/config.js')) return route.fulfill({
      contentType: 'text/javascript', body: 'export const WORKER_URL=' + JSON.stringify(origin),
    });
    if (url.pathname.endsWith('/api/status')) return route.fulfill({ json: { available: true } });
    if (!url.pathname.endsWith('/api/generate')) return route.continue();
    const payload = route.request().postDataJSON();
    calls.push(payload);
    if (responseMode === 'miss') return route.fulfill({ status: 404, json: { error: '공개 사용 사진을 찾지 못했습니다.' } });
    const result = { generationMode: 'ai', memes: TEMPLATES.slice(0, 5) };
    if (payload.visualMode === 'search' && payload.includeIllustration) {
      result.sceneImage = responseMode === 'broken' ? 'data:image/jpeg;base64,QUJD' : photo;
      result.imageCredit = responseMode === 'spoof' ? { ...source, sourceUrl: 'https://example.org/fake' } : source;
    }
    return route.fulfill({ json: result });
  });
  await page.goto(base);
  const draw = page.getByRole('radio', { name: 'AI가 문구에 맞는 그림을 그려 짤 만들기', exact: true });
  const search = page.getByRole('radio', { name: 'AI가 인터넷에서 문구에 맞는 사진을 찾아 짤 만들기', exact: true });
  assert.ok(await draw.isChecked());
  await draw.focus();
  await page.keyboard.press('ArrowRight');
  assert.ok(await search.isChecked());
  const [a, b] = await Promise.all([draw.boundingBox(), search.boundingBox()]);
  assert.ok(b.y > a.y + a.height, 'mode choices stack at 320px');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '320px document fits viewport');
  photo = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 120; canvas.height = 80;
    const g = canvas.getContext('2d');
    g.fillStyle = '#ffbb63'; g.fillRect(0, 0, 120, 80);
    g.fillStyle = '#432c35'; g.fillRect(50, 22, 28, 16);
    return canvas.toDataURL('image/png');
  });
  await page.locator('#prompt').fill('하품하는 고양이와 월요일');
  await page.locator('#generate').click();
  assert.match(await page.locator('#modal-body').innerText(), /Gemini.*검색어.*Wikimedia Commons.*API/s);
  await page.getByRole('button', { name: '검색 취소', exact: true }).click();
  await page.locator('#search-recovery').waitFor();
  assert.equal(calls.length, 0);
  assert.ok(!await page.locator('#results').isVisible());
  await page.locator('#retry-search').click();
  await page.getByRole('button', { name: '동의하고 검색' }).click();
  await page.locator('#results .image-credit').waitFor();
  await finished();
  assertPayload({ visualMode: 'search', scene: true, image: false });
  assert.equal(await page.locator('.result-card').count(), 5);
  const credit = page.locator('#results .image-credit');
  assert.equal(await credit.getByRole('link', { name: source.title }).getAttribute('href'), source.sourceUrl);
  assert.equal(await credit.getByRole('link', { name: 'CC0' }).getAttribute('href'), source.licenseUrl);
  assert.match(await credit.innerText(), /Test photographer/);
  await reroll('문구만 다시 생성');
  assertPayload({ visualMode: 'search', scene: false, image: false });
  await reroll('스타일만 다시 생성');
  assertPayload({ visualMode: 'search', scene: false, image: false });
  assert.ok(await credit.isVisible());
  await reroll('다른 밈 만들기');
  assertPayload({ visualMode: 'search', scene: true, image: false });
  assert.equal(calls.length, 4);
  await page.locator('.result-card').first().getByRole('button', { name: '편집하기' }).click();
  await page.locator('.ed-canvas').waitFor();
  const stored = await page.evaluate(async () => (await import('./js/storage.js')).loadDraft());
  assert.deepEqual(stored.images[0].credit, source);
  assert.equal(stored.images[0].src, photo);
  await page.locator('[data-nav=home]').click();
  for (const failure of ['miss', 'broken', 'spoof']) {
    responseMode = failure;
    await page.locator('#generate').click();
    await finished();
    assert.ok(await page.locator('#search-recovery').isVisible());
    assert.ok(!await page.locator('#results').isVisible());
    assert.match(await page.locator('#form-msg').innerText(), /찾지 못|열 수 없|출처/);
  }
  await page.locator('#switch-draw').click();
  assert.ok(await draw.isChecked());
  responseMode = 'ok';
  await search.check();
  await page.locator('#photo').setInputFiles({ name: 'test.png', mimeType: 'image/png', buffer: Buffer.from(photo.split(',')[1], 'base64') });
  await page.locator('#photos img').waitFor();
  assert.ok(await search.isDisabled());
  assert.match(await page.locator('#visual-mode-note').innerText(), /사진을 우선/);
  await page.locator('#generate').click();
  await page.getByRole('button', { name: '동의하고 생성' }).click();
  await finished();
  assertPayload({ visualMode: 'draw', scene: false, image: true });
  assert.equal(await page.locator('#results .image-credit').count(), 0);
  assert.match(await page.locator('.result-note').innerText(), /올린 사진/);
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  console.log('PASS: 320px keyboard modes, scoped consent, five sourced results, source reuse and new search, draft attribution, HTTP miss/broken image/untrusted credit recovery, upload precedence. All requests used local fixtures.');
} finally {
  await browser.close();
}
