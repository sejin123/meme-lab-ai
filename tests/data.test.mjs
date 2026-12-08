import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { CATEGORIES, CHARACTERS, TEMPLATES } from '../js/catalog.js';
import { recommendOffline, randomTemplate } from '../js/rules.js';
import { createProject, validateProject, validateImageCredit } from '../js/project.js';
import { serializeProject, importProject } from '../js/storage.js';

test('12 licensed source illustrations and at least 5 templates per category', async () => {
  assert.equal(CHARACTERS.length, 12);
  assert.equal(CATEGORIES.length, 12);
  assert.equal(new Set(TEMPLATES.map((m) => m.id)).size, TEMPLATES.length);
  for (const c of CATEGORIES) assert(TEMPLATES.filter((m) => m.category === c.id).length >= 5);
  for (const art of CHARACTERS) {
    const svg = await readFile(new URL(art.src), 'utf8');
    assert.match(svg, /<svg /);
    assert.doesNotMatch(svg, /<script|<image |externalResourcesRequired|<foreignObject|\bonload=/i);
  }
  for (const m of TEMPLATES) assert.deepEqual(validateProject(createProject(m)).style, m.style);
});

test('rule classifier honors subject, chosen category and labels output', () => {
  for (const [text, category] of [
    ['교수님이 과제를 내주셨다', 'student'],
    ['퇴근 직전 회의 공지', 'work'],
    ['가챠 끝에 티어 올렸다', 'gaming'],
  ]) {
    const batch = recommendOffline({ text, aspectRatio: '9:16' });
    assert.equal(batch.analysis.category, category);
    assert.equal(batch.generationMode, 'rules');
    assert.equal(batch.memes.length, 5);
    assert.equal(new Set(batch.memes.map((m) => m.title)).size, 5);
    assert(batch.memes.every((m) => m.aspectRatio === '9:16'));
  }
  assert.equal(recommendOffline({ text: '회의', category: '반려동물' }).analysis.category, 'pets');
});

test('image count drives layouts and image statistics affect composition', () => {
  const result = recommendOffline({
    images: ['a', 'b', 'c', 'd'],
    imageStats: { brightness: 0.1, saturation: 0.1, color: '#568942' },
  });
  assert(result.memes.some((m) => m.layout === 'comic'));
  assert(result.memes.some((m) => m.layout.startsWith('split-')));
  assert(result.memes.some((m) => m.filter === 'overexpose'));
  assert(result.memes.some((m) => m.textColor === '#568942'));
  assert(recommendOffline({ images: ['a'] }).memes.every((m) => m.layout === 'single'));
});

test('random recommendations avoid immediate repetition and honor category', () => {
  let last = '';
  for (let i = 0; i < 40; i++) {
    const meme = randomTemplate('월요일');
    assert.equal(meme.category, 'monday');
    assert.notEqual(meme.id, last);
    last = meme.id;
  }
});

test('style-only and caption-only changes preserve the selected fields', () => {
  const previous = TEMPLATES[1];
  let result = recommendOffline({ text: '과제', action: '스타일만 다시 생성', previous });
  assert.equal(new Set(result.memes.map((m) => m.style)).size, 5);
  assert(result.memes.every((m) => m.topText === previous.topText && m.bottomText === previous.bottomText));
  result = recommendOffline({ text: '과제', action: '문구만 다시 생성', previous });
  assert(result.memes.every((m) => m.style === previous.style && m.filter === previous.filter));
});

test('invalid import rejected without side effects', async () => {
  const project = createProject();
  const stable = serializeProject(project);
  await assert.rejects(importProject('{"bad":'), /문법/);
  for (const patch of [
    { schemaVersion: 99 },
    { elements: 42 },
    { canvasHeight: 1 },
    { background: 'javascript:' },
    { images: [{ src: 'https://example.invalid/file.png' }] },
  ]) {
    await assert.rejects(importProject(JSON.stringify({ ...project, ...patch })));
  }
  assert.equal(serializeProject(project), stable);
});

test('an embedded search image keeps its credit through JSON; only source and license links are accepted', () => {
  const credit = {
    title: 'Sleeping cat', author: 'A photographer', provider: 'Wikimedia Commons',
    license: 'CC0', licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Sleeping_cat.jpg',
  };
  const p = createProject({ image: 'data:image/png;base64,YQ==' });
  p.images[0].credit = credit;
  assert.deepEqual(validateProject(JSON.parse(serializeProject(p))).images[0].credit, credit);
  for (const changes of [
    { author: [] }, { title: '' }, { provider: 'unknown' },
    { sourceUrl: 'https://commons.wikimedia.org.example.org/wiki/File:cat.jpg' },
    { sourceUrl: 'https://commons.wikimedia.org/wiki/Special:Redirect' },
    { sourceUrl: 'javascript:alert(1)' }, { license: 'unknown' }, { licenseUrl: 'https://example.org/' },
  ]) assert.throws(() => validateImageCredit({ ...credit, ...changes }));
  p.images[0].src = 'original-01';
  assert.throws(() => validateProject(p));
});
