// Run after installing the root dev dependency. An isolated server, context and database are used.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { once } from 'node:events';
import assert from 'node:assert/strict';

const socket = createServer();
socket.listen(0, '127.0.0.1');
await once(socket, 'listening');
const port = socket.address().port;
socket.close();
await once(socket, 'close');
const origin = 'http://127.0.0.1:' + port;
const server = spawn(process.execPath, ['scripts/serve.mjs', String(port)], {
  stdio: ['ignore', 'pipe', 'inherit'],
});
let browser;
try {
  await once(server.stdout, 'data');
  const executablePath = [
    process.env.BROWSER_PATH,
    chromium.executablePath(),
    (process.env.ProgramFiles || '') + '/Google/Chrome/Application/chrome.exe',
    (process.env['ProgramFiles(x86)'] || '') + '/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome',
  ].find((p) => p && existsSync(p));
  if (!executablePath) throw Error('BROWSER_PATH에 Chromium 브라우저 경로를 지정해 주세요.');
  const context = await chromium.launchPersistentContext('', {
    executablePath,
    headless: true,
    serviceWorkers: 'block',
  });
  browser = context;
  const page = await context.newPage();
  await page.goto(origin);
  const session = await context.newCDPSession(page);
  await session.send('Storage.overrideQuotaForOrigin', { origin, quotaSize: 131072 });
  const limits = await session.send('Storage.getUsageAndQuota', { origin });
  assert(limits.overrideActive && limits.quota === 131072);
  await page.evaluate(async () => {
    globalThis.s = await import('./js/storage.js');
    globalThis.r = await import('./js/render.js');
    globalThis.catalog = await import('./js/catalog.js');
    globalThis.p = r.createProject(catalog.TEMPLATES[0]);
    await s.saveDraft(p);
    globalThis.t = await s.saveTemplate(p, { name: '저장 보호 검사' });
  });
  const artStats = await page.evaluate(async () => {
    const rules = await import('./js/rules.js');
    return Promise.all(
      catalog.CHARACTERS.map(async (a) => {
        const im = await r.loadImage(a.id);
        const stats = await rules.analyzeImage(a.id);
        return { width: im.naturalWidth, height: im.naturalHeight, stats };
      }),
    );
  });
  assert.equal(artStats.length, 12);
  for (const { width, height, stats } of artStats) {
    assert.deepEqual([width, height], [480, 360]);
    assert(stats.brightness > 0 && stats.brightness < 1);
    assert(stats.saturation > 0 && stats.saturation < 1);
    assert.match(stats.color, /^#[a-f0-9]{6}$/i);
  }
  console.log('PASS 12 SVGs decode at 480×360 and yield local color statistics');
  const originalID = await page.evaluate(() => t.id);
  const rejected = await page.evaluate(async () => {
    const good = JSON.stringify(p);
    const invalidPositions = structuredClone(p);
    invalidPositions.elements[0].x = 1.1;
    const corrupt = structuredClone(p);
    corrupt.images[0].src = 'data:image/png;base64,iVBORw==';
    const untrusted = structuredClone(p);
    untrusted.chatProfile = 'https://example.invalid/img.png';
    const cases = [
      '{broken',
      JSON.stringify({ ...p, schemaVersion: 2 }),
      JSON.stringify({ ...p, elements: 0 }),
      JSON.stringify(invalidPositions),
      JSON.stringify(corrupt),
      JSON.stringify(untrusted),
    ];
    const errors = [];
    for (const raw of cases) {
      try {
        await s.importProject(raw);
        errors.push('');
      } catch (e) {
        errors.push(e.message);
      }
    }
    const restored = await s.importProject(new Blob(['\uFEFF' + s.serializeProject(p)]));
    return {
      errors,
      exact: JSON.stringify(restored) === good,
      draft: JSON.stringify(await s.loadDraft()) === good,
      record: (await s.listTemplates())[0].name,
    };
  });
  assert(rejected.errors.every(Boolean));
  assert(rejected.exact && rejected.draft);
  assert.equal(rejected.record, '저장 보호 검사');
  console.log(
    'PASS JSON round trip, malformed syntax, schema, type, coordinate, decode and remote URL checks',
  );
  const quota = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = c.height = 640;
    const ctx = c.getContext('2d');
    const noise = ctx.createImageData(640, 640);
    for (let i = 0; i < noise.data.length; i += 65536)
      crypto.getRandomValues(noise.data.subarray(i, Math.min(i + 65536, noise.data.length)));
    ctx.putImageData(noise, 0, 0);
    const huge = structuredClone(p);
    huge.images[0].src = c.toDataURL('image/png');
    const result = [];
    for (const call of [
      () => s.saveDraft(huge),
      () => s.saveTemplate(huge, { id: t.id, name: '변경 시도' }),
    ]) {
      try {
        await call();
        result.push('');
      } catch (e) {
        result.push(e.message);
      }
    }
    return {
      result,
      bytes: huge.images[0].src.length,
      unchanged: JSON.stringify(await s.loadDraft()) === JSON.stringify(p),
      old: (await s.listTemplates())[0].name,
    };
  });
  assert(
    quota.result.every((x) => x.includes('부족')),
    JSON.stringify(quota),
  );
  assert(quota.unchanged);
  assert.equal(quota.old, '저장 보호 검사');
  console.log(
    'PASS real 128 KiB storage quota rejects ' +
      quota.bytes +
      ' byte data URI, preserving draft and saved record',
  );
  await session.send('Storage.overrideQuotaForOrigin', { origin });
  await page.reload();
  const crud = await page.evaluate(async (old) => {
    const store = await import('./js/storage.js'),
      r = await import('./js/render.js');
    const before = await store.listTemplates();
    const p = await store.loadDraft();
    const next = await store.saveTemplate(p, { id: old, name: '수정된 이름' });
    const entries = await Promise.all(['두 번째', '세 번째'].map((name) => store.saveTemplate(p, { name })));
    await store.deleteTemplate(old);
    let staleFailed = false;
    try {
      await store.saveTemplate(p, { id: old, name: '삭제 취소' });
    } catch {
      staleFailed = true;
    }
    await store.deleteTemplate(entries[0].id);
    return {
      before: before.map((v) => v.name),
      renamed: next.project.name,
      staleFailed,
      names: (await store.listTemplates()).map((r) => r.name),
    };
  }, originalID);
  assert.deepEqual(crud.before, ['저장 보호 검사']);
  assert.equal(crud.renamed, '수정된 이름');
  assert(crud.staleFailed);
  assert.deepEqual(crud.names, ['세 번째']);
  console.log('PASS three user templates, reload, atomic rename, delete and stale update');
} finally {
  if (browser) await browser.close();
  server.kill();
}
