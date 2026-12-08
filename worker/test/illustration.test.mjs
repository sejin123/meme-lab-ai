import { test } from 'node:test';
import assert from 'node:assert/strict';
import { illustrationLimits as limits, validateIllustration } from '../../js/scene-art.js';

const path = (d, fill = '#A5D4B2') => ({ d, fill, stroke: '#202020', strokeWidth: 2 });
function drawing(d = 'M0 0L12 20Z') {
  return { background: '#FFDE73', paths: [
    path('M10 30h100v80H10z'), path('M70 85q20-10 30 0t30 0'), path(d),
  ] };
}
test('valid paths retain their geometry through validation and JSON round-trip', () => {
  for (const d of [
    'M120,120 140,140 135,175z', 'm200 80c5 2 10 2 15 3s4 2 8 6z',
    'M30 50 Q45 20 70 50 T110 50', 'M100 130 A35 20 15 0 1 180 130 a35 20 15 0 1 -80 0Z',
    'M.5-.5L10.75,+30Z', 'M10 10L20 20z m30 0 5 20 10-10z',
  ]) {
    const original = drawing(d);
    assert.deepEqual(validateIllustration(JSON.parse(JSON.stringify(original))), original);
  }
});
test('reject malformed or out-of-bounds geometry before rasterization', () => {
  for (const d of [
    '', 'L0 0', 'M9 9Z', 'M0,0,,L10 10', 'M0 0L3,', 'M0 0C1 1 2 2 3', 'M0 0L20 20Z5 5',
    'M0 0LNaN 1', 'M0 0L1e99 2', 'M0 0l500 0 500 0', 'M0 0C2 1 5 900 8 7',
    'M0 0A10 20 0 2 0 8 8', 'M0 0A10 20 0 0.0 1 8 8', 'M0 0A-10 8 20 0 1 12 13',
    'M0 0A10 20 361 0 1 20 30', 'M0 0L10 10</path>', 'M0 0U20 30',
  ]) assert.throws(() => validateIllustration(drawing(d)), { message: /경로/ });
});
test('reject external paint, invisible art, unknown fields and over-budget drawings', () => {
  const mutations = [
    (s) => { s.paths[0].fill = 'url(external.svg)'; },
    (s) => { s.paths[0].strokeWidth = 17; },
    (s) => { s.paths[0].strokeWidth = NaN; },
    (s) => { s.paths[0].extra = '<svg/>'; },
    (s) => { s.external = 'https://example.invalid'; },
    (s) => { s.background = 'none'; },
    (s) => { s.paths.length = 2; },
    (s) => { s.paths = Array(limits.maxPaths + 1).fill(s.paths[0]); },
    (s) => { s.paths[0].d += ' '.repeat(limits.pathChars); },
    (s) => { s.paths = Array(30).fill(path('M0 0' + ' L1 2'.repeat(84))); },
    (s) => { s.paths = Array.from({ length: 20 }, (_, n) => path('M1 2L3 4', '#' + n.toString(16).padStart(6, '0'))); },
    (s) => { s.paths.forEach((p) => { p.fill = s.background; p.strokeWidth = 0; }); },
  ];
  for (const change of mutations) {
    const value = drawing();
    change(value);
    assert.throws(() => validateIllustration(value));
  }
});
