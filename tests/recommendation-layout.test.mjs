import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createProject, makeImage, RATIOS, STYLES, validateProject } from '../js/project.js';
import { composeAIRecommendation } from '../js/recommendation-layout.js';

const oldSuggestion = JSON.parse(await readFile(new URL('./fixtures/live-gemini-pov.json', import.meta.url)));
const bounds = l => [l.x - l.w / 2, l.y - l.h / 2, l.x + l.w / 2, l.y + l.h / 2];
const intersects = (a, b) => a[0] < b[2] - 1e-6 && a[2] > b[0] + 1e-6 && a[1] < b[3] - 1e-6 && a[3] > b[1] + 1e-6;

test('new illustration captions and the speech bubble stay outside the full 4:3 illustration', () => {
  const typefaces = new Set();
  for (const style of Object.keys(STYLES)) {
    for (const aspectRatio of Object.keys(RATIOS)) {
      const suggestion = { ...oldSuggestion, style, aspectRatio, generationMode: 'ai' };
      const project = createProject(suggestion);
      project.background = '#bed5a0';
      composeAIRecommendation(project, suggestion);
      const ratio = project.canvasWidth / project.canvasHeight, im = project.images[0];
      const w = im.scale * Math.min(1, (4 / 3) / ratio), h = w * ratio / (4 / 3);
      const art = bounds({ ...im, w, h });
      const text = project.elements.filter(l => l.type === 'text' || l.type === 'bubble');
      typefaces.add(text.map(l => [l.font, l.weight, l.size, l.align].join('-')).join('/'));
      for (const [i, layer] of text.entries()) {
        const box = bounds(layer);
        assert(!intersects(box, art), style + '/' + aspectRatio + ': ' + layer.text);
        assert(box[0] >= 0 && box[1] >= 0 && box[2] <= 1 && box[3] <= 1);
        assert(text.slice(i + 1).every(other => !intersects(box, bounds(other))));
      }
      assert.deepEqual(validateProject(JSON.parse(JSON.stringify(project))), project);
    }
  }
  assert.equal(typefaces.size, 5);
});

test('single captions, left-side photo space and a lower photo band preserve the full-bleed image', () => {
  const image = 'data:image/png;base64,aA==';
  for (const [x, y, axis] of [[0.17, 0.49, 'left'], [0.82, 0.5, 'right'], [0.52, 0.80, 'lower']]) {
    for (const aspectRatio of Object.keys(RATIOS)) {
      const suggestion = { image, style: 'pov', aspectRatio, topText: '', bottomText: '이제 내 차례',
        speechBubbles: ['잠깐!'], textPosition: { x, y } };
      const photo = createProject(suggestion);
      const initial = { ...photo.images[0] };
      composeAIRecommendation(photo, suggestion, { isPhoto: true });
      assert.deepEqual(photo.images[0], initial);
      for (const l of photo.elements) {
        const b = bounds(l);
        if (axis === 'left') assert(b[2] < 0.50);
        if (axis === 'right') assert(b[0] > 0.50);
        if (axis === 'lower') assert(b[1] > 0.5);
      }
      const scene = createProject(suggestion);
      composeAIRecommendation(scene, suggestion, { isPhoto: false });
      assert.equal(scene.images[0].fit, 'contain');
      assert.equal(makeImage(image).fit, 'cover');
    }
  }
});

test('legacy project JSON and stored historic source suggestion keep their layer settings', () => {
  const legacy = createProject({ ...oldSuggestion, generationMode: 'ai' });
  delete legacy.images[0].fit;
  assert.deepEqual(validateProject(JSON.parse(JSON.stringify(legacy))), legacy);
  const bubble = legacy.elements.find(l => l.type === 'bubble');
  assert.deepEqual([bubble.x, bubble.y, bubble.w, bubble.h], [0.55, 0.32, 0.58, 0.23]);
  assert(!legacy.elements.some(l => l.lineBreak));
  const malformed = structuredClone(legacy);
  malformed.images[0].fit = 'unexpected';
  assert.throws(() => validateProject(malformed));
});

test('a square generated raster fits every caption layout without covering its text', () => {
  for (const aspectRatio of Object.keys(RATIOS)) {
    for (const style of Object.keys(STYLES)) {
      const suggestion = { style, aspectRatio, topText: '잠시 후', bottomText: '커피가 식었다' };
      const project = createProject(suggestion);
      composeAIRecommendation(project, suggestion, { isPhoto: false, imageRatio: 1 });
      const im = project.images[0], ratio = project.canvasWidth / project.canvasHeight;
      const w = im.scale * Math.min(1, 1 / ratio), h = w * ratio;
      const image = bounds({ ...im, w, h });
      assert.equal(im.fit, 'contain');
      assert(image[0] >= 0 && image[1] >= 0 && image[2] <= 1 && image[3] <= 1);
      for (const caption of project.elements) assert(!intersects(image, bounds(caption)));
    }
  }
});
