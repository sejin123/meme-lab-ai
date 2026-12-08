import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { generateSceneImage } from '../src/scene-image.js';

const prompt = 'An office worker lowers a laptop lid when two calendar invitations appear.';
const jpeg = (await readFile(new URL('sample-jpeg.txt', import.meta.url), 'utf8')).trim();
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jQZkAAAAASUVORK5CYII=';
const binding = image => ({ run: async () => ({ image }) });

test('one four-step FLUX request accepts JPEG and PNG and uses the actual file header', async () => {
  for (const [image, mime] of [[jpeg, 'jpeg'], [png, 'png']]) {
    let calls = 0;
    const ai = { run: async (model, inputs, options) => {
      calls++;
      assert.equal(model, '@cf/black-forest-labs/flux-1-schnell');
      assert.deepEqual(inputs, { prompt, steps: 4 });
      assert.ok(options.signal instanceof AbortSignal);
      return { image };
    } };
    assert.equal(await generateSceneImage(ai, ' ' + prompt + ' '), 'data:image/' + mime + ';base64,' + image);
    assert.equal(calls, 1);
  }
});

test('unavailable binding, empty or excessive prompt, provider overload, and malformed output return null', async () => {
  assert.equal(await generateSceneImage(null, prompt), null);
  let calls = 0;
  const overloaded = { run: async () => { calls++; throw Error('overloaded'); } };
  for (const text of ['  ', 'a'.repeat(2049)]) assert.equal(await generateSceneImage(overloaded, text), null);
  assert.equal(calls, 0);
  assert.equal(await generateSceneImage(overloaded, prompt), null);
  assert.equal(calls, 1);
  const largeDimensions = Buffer.from(png, 'base64');
  largeDimensions.writeUInt32BE(65535, 16);
  const damagedJpeg = Buffer.from(jpeg, 'base64').subarray(0, -8);
  const bad = [
    null, {}, 'https://example.invalid/image.png', 'data:image/png;base64,' + png, 'no#base64',
    btoa('<svg></svg>'), 'A'.repeat(4 * Math.ceil((4 * 1024 * 1024) / 3) + 4),
    largeDimensions.toString('base64'), damagedJpeg.toString('base64'),
    Buffer.from(png, 'base64').subarray(0, 33).toString('base64'),
  ];
  for (const image of bad) assert.equal(await generateSceneImage(binding(image), prompt), null);
});

test('caller cancellation prevents new calls and interrupts an active request; timeout returns null', async () => {
  let calls = 0, nextSignal;
  const ai = { run: (_, __, { signal }) => {
    calls++;
    nextSignal = signal;
    return new Promise(() => {});
  } };
  await assert.rejects(generateSceneImage(ai, prompt, AbortSignal.abort()), { name: 'AbortError' });
  assert.equal(calls, 0);
  const caller = new AbortController();
  const underway = generateSceneImage(ai, prompt, caller.signal);
  caller.abort();
  await assert.rejects(underway, { name: 'AbortError' });
  assert.equal(nextSignal.aborted, true);
  assert.equal(calls, 1);

  const timeout = generateSceneImage(ai, prompt, null, 5);
  // Node's AbortSignal.timeout uses an unreferenced timer.
  await new Promise(resolve => setTimeout(resolve, 15));
  assert.equal(await timeout, null);
  assert.equal(nextSignal.aborted, true);
  assert.equal(calls, 2);
});
