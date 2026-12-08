import assert from 'node:assert/strict';
import test from 'node:test';
import { searchInternetImage } from '../src/internet-image.js';

const thumb = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Yawning_dog.png/960px-Yawning_dog.png';
const source = 'https://commons.wikimedia.org/wiki/File:Yawning_dog.png';
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jQZkAAAAASUVORK5CYII=';
const makeRaster = () => new Response(Buffer.from(png, 'base64'), { headers: { 'Content-Type': 'image/png' } });
const files = pages => Response.json({ batchcomplete: true, query: { pages } });
function file(title = 'Yawning dog.png', img = {}, rights = {}) {
  return { ns: 6, index: 1, title: 'File:' + title, imageinfo: [{
    thumbwidth: 960, thumbheight: 640, thumburl: thumb, descriptionurl: source, mime: 'image/png', ...img,
    extmetadata: { License: { value: 'cc0' }, LicenseShortName: { value: 'CC0' },
      Artist: { value: '<span>Alice &amp; Bob</span>' }, ...rights },
  }] };
}
const status = n => error => error.status === n;

test('real file-namespace search preserves query priority, accepts only reusable relevant files, strips markup and tracking', async () => {
  const queries = [], downloads = [];
  const result = await searchInternetImage(['meeting notification', 'yawning dog', 'cat'], undefined, async (url, opts) => {
    assert.equal(opts.redirect, 'manual');
    assert.ok(opts.signal instanceof AbortSignal);
    const { hostname, pathname, searchParams: params } = new URL(url);
    if (hostname === 'commons.wikimedia.org') {
      assert.equal(pathname, '/w/api.php');
      assert.equal(params.get('generator'), 'search');
      assert.equal(params.get('gsrnamespace'), '6');
      queries.push(params.get('gsrsearch'));
      if (queries.length === 1) return Response.json({ batchcomplete: true });
      return files([
        file('Yawning dog diagram.png'), file('Sleepy child.png'), file('Yawning dog.png', { thumbheight: 42 }),
        file('Yawning dog.png', {}, { License: { value: 'cc-by' }, LicenseShortName: { value: 'CC BY' } }),
        file('Yawning dog.png', {}, { Restrictions: { value: 'personality' } }),
        file('Yawning dog.png', { thumburl: thumb + '?utm_source=wikimedia', descriptionurl: source + '?uselang=en' }),
      ]);
    }
    downloads.push(url);
    return makeRaster();
  });
  assert.deepEqual(queries, ['meeting notification', 'yawning dog'].map(q => q + ' filetype:bitmap haslicense:unrestricted'));
  assert.deepEqual(downloads, [thumb]);
  assert.equal(result.sceneImage, 'data:image/png;base64,' + png);
  assert.deepEqual(result.imageCredit, {
    provider: 'Wikimedia Commons', title: 'Yawning dog.png', author: 'Alice & Bob', sourceUrl: source,
    license: 'CC0', licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
  });
});

test('public domain works must have consistent labels; explicit diagram queries may use diagrams', async () => {
  const publicDomain = { License: { value: 'pd' }, LicenseShortName: { value: 'Public domain' }, Copyrighted: { value: 'False' } };
  const matches = [file('Dog diagram.png', {}, publicDomain)];
  const result = await searchInternetImage(['dog diagram'], undefined, async url => url === thumb ? makeRaster() : files(matches));
  assert.equal(result.imageCredit.license, 'Public domain');
  assert.equal(result.imageCredit.licenseUrl, 'https://creativecommons.org/publicdomain/mark/1.0/');
  const invalid = [
    file('Dog diagram.png', {}, { ...publicDomain, Copyrighted: { value: 'True' } }),
    file('Dog diagram.png', {}, { ...publicDomain, AttributionRequired: { value: 'true' } }),
    file('Dog diagram.png', {}, { ...publicDomain, License: { value: 'cc-by' } }),
  ];
  await assert.rejects(searchInternetImage(['dog diagram'], undefined, async () => files(invalid)), status(404));
});

test('after three specific no-matches, try the first subject and action once and never broaden to the subject alone', async () => {
  const specific = ['dog yawning lying on bed', 'puppy big yawn close up', 'tired dog waking up'];
  const lookedUp = [];
  const result = await searchInternetImage(specific, undefined, async url => {
    if (url === thumb) return makeRaster();
    const query = new URL(url).searchParams.get('gsrsearch').split(' filetype:')[0];
    lookedUp.push(query);
    return files(query === 'dog yawning' ? [file()] : []);
  });
  assert.deepEqual(lookedUp, [...specific, 'dog yawning']);
  assert.equal(result.imageCredit.title, 'Yawning dog.png');

  const compact = ['photo of penguin sliding on ice', 'penguin sliding'];
  lookedUp.length = 0;
  await assert.rejects(searchInternetImage(compact, undefined, async url => {
    lookedUp.push(new URL(url).searchParams.get('gsrsearch').split(' filetype:')[0]);
    return files([]);
  }), status(404));
  assert.deepEqual(lookedUp, compact);
});

test('deny foreign or credentialed media URLs, subdomain tricks, foreign credit URLs and non-raster files', async () => {
  const matches = [
    file('Yawning dog.png', { thumburl: thumb.replace('thumb.wikimedia.org', 'evil.example') }),
    file('Yawning dog.png', { thumburl: thumb.replace('thumb.wikimedia.org', 'thumb.wikimedia.org.evil.example') }),
    file('Yawning dog.png', { thumburl: thumb.replace('thumb.wikimedia.org', 'me:password@thumb.wikimedia.org') }),
    file('Yawning dog.png', { thumburl: thumb.replace('https:', 'http:') }),
    file('Yawning dog.png', { descriptionurl: source.replace('commons.wikimedia.org', 'evil.example') }),
    file('Yawning dog.png', { mime: 'image/svg+xml' }),
  ];
  let searches = 0;
  await assert.rejects(searchInternetImage(['dog', 'barking dog', 'sleepy dog', 'extra'], undefined, async url => {
    assert.equal(new URL(url).hostname, 'commons.wikimedia.org');
    searches++;
    return files(matches);
  }), status(404));
  assert.equal(searches, 3);
});

test('distinguish empty result from upstream problems, including oversized streamed bodies, invalid rasters and redirects', async () => {
  const hugePng = Buffer.from(png, 'base64');
  hugePng.writeUInt32BE(99999, 16);
  const badMedia = [
    () => Response.redirect('https://unrelated.example/file.png'),
    () => new Response('<svg/>', { headers: { 'Content-Type': 'image/svg+xml' } }),
    () => new Response(hugePng, { headers: { 'Content-Type': 'image/png' } }),
    () => new Response(new Uint8Array(2 * 1024 * 1024 + 1), { headers: { 'Content-Type': 'image/png' } }),
    () => new Response('short body', { headers: { 'Content-Type': 'image/png', 'Content-Length': '8000000' } }),
  ];
  for (const reply of badMedia) {
    const urls = [];
    await assert.rejects(searchInternetImage(['dog'], undefined, async (url, opts) => {
      urls.push(url);
      assert.equal(opts.redirect, 'manual');
      return new URL(url).hostname === 'commons.wikimedia.org' ? files([file()]) : reply();
    }), status(503));
    assert.equal(urls.length, 2);
    assert.equal(urls[1], thumb);
  }
  for (const badSearch of [() => new Response('busy', { status: 429 }), () => Response.json({ error: { code: 'upstream' } }),
    () => new Response('html'), () => new Response(new Uint8Array(800_000))]) {
    await assert.rejects(searchInternetImage(['dog'], undefined, badSearch), status(503));
  }
  await assert.rejects(searchInternetImage(['dog'], undefined, async url =>
    url === thumb ? new Response(null, { status: 404 }) : files([file()])), status(404));
});

test('continue past a missing image and preserve client cancellation', async () => {
  const alternate = thumb.replaceAll('Yawning_dog', 'Dog_yawning');
  const result = await searchInternetImage(['dog'], undefined, async url => {
    if (url === thumb) return new Response(null, { status: 404 });
    if (url === alternate) return makeRaster();
    return files([file(), file('Dog yawning.png', { thumburl: alternate })]);
  });
  assert.equal(result.imageCredit.title, 'Dog yawning.png');
  const ctl = new AbortController();
  await assert.rejects(searchInternetImage(['dog'], ctl.signal, async (_, { signal }) => {
    ctl.abort();
    signal.throwIfAborted();
  }), { name: 'AbortError' });
  await assert.rejects(searchInternetImage(['dog'], ctl.signal, () => assert.fail('fetch after abort')), { name: 'AbortError' });
});
