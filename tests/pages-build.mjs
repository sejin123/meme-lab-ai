import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

// Serve only the final build under a project path, as GitHub Pages does.
const root = new URL('../dist/', import.meta.url);
const prefix = '/meme-lab-ai/';
const mime = {
  html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml',
  woff2: 'font/woff2', ttf: 'font/ttf', png: 'image/png',
};
const server = http.createServer(async (request, response) => {
  try {
    const path = new URL(request.url, 'http://localhost').pathname;
    if (!path.startsWith(prefix)) throw Error();
    const file = new URL(path.slice(prefix.length) || 'index.html', root);
    if (!file.href.startsWith(root.href)) throw Error();
    const bytes = await readFile(file);
    response.writeHead(200, { 'Content-Type': mime[file.pathname.split('.').at(-1)] || 'text/plain' });
    response.end(bytes);
  } catch { response.writeHead(404); response.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => { if (response.status() >= 400) errors.push(response.url()); });
  const base = 'http://127.0.0.1:' + server.address().port + prefix;
  await page.goto(base);
  await page.waitForSelector('#picks .template-card');
  const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
  assert.equal(scope, base);
  await page.locator('#random').click();
  await page.waitForSelector('.result-card:nth-child(5) canvas');
  await page.locator('.result-card').first().getByRole('button', { name: '편집하기' }).click();
  await page.waitForFunction(() => document.querySelector('.ed-canvas')?.width === 1080);
  assert.deepEqual(errors, []);
  console.log('PASS: dist/ at a Pages project subpath, service-worker scope, assets, five cards and editor.');
} finally {
  await browser.close();
  server.close();
}
