// Exercises the real rasterizer and editor image loader with Chromium. All requests stay in this harness.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome', headless: true });
try {
  const page = await browser.newPage({ deviceScaleFactor: 2, serviceWorkers: 'block' });
  const root = new URL('../', import.meta.url);
  const allowed = new Set(['js/illustration.js', 'js/scene-art.js', 'js/image-io.js', 'js/project.js']);
  const unexpected = [];
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    const file = url.pathname.slice(1);
    if (url.origin === 'http://localhost' && file === '') {
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8">' });
    }
    if (url.origin === 'http://localhost' && allowed.has(file)) {
      return route.fulfill({ contentType: 'text/javascript', body: await readFile(new URL(file, root)) });
    }
    unexpected.push(file);
    return route.abort();
  });
  await page.goto('http://localhost/');
  const result = await page.evaluate(async () => {
    const { renderIllustration } = await import('./js/illustration.js');
    const { loadImage } = await import('./js/image-io.js');
    const scene = {
      background: '#f9eec1',
      paths: [
        { d: 'M48 60 H432 V300 H48 Z', fill: '#ffcb27', stroke: '#172311', strokeWidth: 6 },
        { d: 'M190 180 C190 115 290 115 290 180 C290 245 190 245 190 180 Z', fill: '#e86ba2', stroke: 'none', strokeWidth: 0 },
        { d: 'M200 250 L280 250', fill: 'none', stroke: '#154ba9', strokeWidth: 8 },
      ],
    };
    const png = renderIllustration(scene);
    const img = await loadImage(png);
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(img, 0, 0);
    function sample(x, y) {
      return [...context.getImageData(x * 4, y * 4, 1, 1).data];
    }
    function rejected(change) {
      const altered = structuredClone(scene);
      change(altered);
      try {
        renderIllustration(altered);
        return false;
      } catch {
        return true;
      }
    }
    return {
      width: img.naturalWidth,
      height: img.naturalHeight,
      bytes: atob(png.slice(png.indexOf(',') + 1)).length,
      background: sample(5, 5),
      border: sample(48, 85),
      rectangle: sample(80, 85),
      layeredCircle: sample(240, 170),
      line: sample(240, 250),
      rejected: [
        rejected((art) => { art.background = 'transparent'; }),
        rejected((art) => { art.paths[0].d = '<path/>'; }),
        rejected((art) => { art.paths[0].fill = 'url(https://example.invalid/paint)'; }),
        rejected((art) => { art.paths[0].strokeWidth = 20; }),
        rejected((art) => { art.paths = Array(49).fill(art.paths[0]); }),
        rejected((art) => { art.paths[0].d = 'M1 1 ' + 'L2 2 '.repeat(300); }),
      ],
    };
  });
  assert.deepEqual([result.width, result.height], [1920, 1440]);
  assert.ok(result.bytes > 0 && result.bytes < 12 * 1024 * 1024);
  assert.deepEqual(result.background, [249, 238, 193, 255]);
  assert.deepEqual(result.border, [23, 35, 17, 255]);
  assert.deepEqual(result.rectangle, [255, 203, 39, 255]);
  assert.deepEqual(result.layeredCircle, [232, 107, 162, 255]);
  assert.deepEqual(result.line, [21, 75, 169, 255]);
  assert.ok(result.rejected.every(Boolean));
  assert.deepEqual(unexpected, []);
  console.log('PASS: 1920×1440 PNG, editor decode, opaque background, path fills, overlap, strokes, six invalid scenes and zero external requests.');
} finally {
  await browser.close();
}
