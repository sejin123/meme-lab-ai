import { chromium } from 'playwright-core';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const out = new URL('../examples/', import.meta.url);
await mkdir(out, { recursive: true });
const liveSuggestion = JSON.parse(await readFile(new URL('fixtures/live-gemini-pov.json', import.meta.url), 'utf8'));
const publicHash = 'f3d735f31d7e622e54cd48b4315b8570cbfb91e08b11e7c89bdb43364e830321';
const digest = (data) => createHash('sha256').update(data).digest('hex');
const publicFile = await readFile(new URL('meme-03.png', out)).catch((error) => {
  if (error.code !== 'ENOENT') throw error;
  return null;
});
if (publicFile) assert.equal(digest(publicFile), publicHash, '공개 앱에서 내려받은 원본 PNG의 지문을 확인하세요.');
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' });
try {
  const page = await browser.newPage();
  const url = new URL('example-render', process.env.MEME_TEST_URL || 'http://127.0.0.1:4173/').href;
  // Use the app's fonts and modules without starting its AI client.
  await page.route(url, (route) => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="./css/style.css">',
  }));
  await page.goto(url);
  const examples = await page.evaluate(async ({ liveSuggestion, publicPNG }) => {
    const { createProject, renderProject, projectBlob, RATIOS } = await import('./js/render.js');
    const { TEMPLATES, CHARACTERS } = await import('./js/catalog.js');
    const recommendations = [
      {
        ...TEMPLATES.find((m) => m.category === 'student' && m.style === 'classic'),
        aspectRatio: '1:1',
        generationMode: 'template',
      },
      {
        ...TEMPLATES.find((m) => m.category === 'work' && m.style === 'variety'),
        aspectRatio: '4:5',
        generationMode: 'template',
      },
      { ...liveSuggestion, generationMode: 'ai' },
    ];
    const output = [];
    for (const m of recommendations) {
      const p = createProject(m);
      p.background = CHARACTERS.find((c) => c.id === m.baseImageId).color;
      const canvas = document.createElement('canvas');
      await renderProject(canvas, p);
      const blob = await projectBlob(p),
        bitmap = await createImageBitmap(blob),
        loaded = document.createElement('canvas');
      [loaded.width, loaded.height] = RATIOS[p.aspectRatio];
      const ctx = loaded.getContext('2d');
      ctx.drawImage(bitmap, 0, 0);
      const prev = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data,
        exported = ctx.getImageData(0, 0, loaded.width, loaded.height).data;
      function difference(pixels) {
        let count = 0;
        for (let i = 0; i < prev.length; i += 4) {
          if (prev[i] !== pixels[i] || prev[i + 1] !== pixels[i + 1] ||
              prev[i + 2] !== pixels[i + 2] || prev[i + 3] !== pixels[i + 3]) count++;
        }
        return count;
      }
      const differing = difference(exported);
      let publicDifference;
      if (m.generationMode === 'ai' && publicPNG) {
        const original = new Image();
        original.src = 'data:image/png;base64,' + publicPNG;
        await original.decode();
        if (original.naturalWidth !== loaded.width || original.naturalHeight !== loaded.height) {
          throw Error('공개 PNG와 재현한 미리보기의 해상도가 다릅니다.');
        }
        ctx.clearRect(0, 0, loaded.width, loaded.height);
        ctx.drawImage(original, 0, 0);
        publicDifference = difference(ctx.getImageData(0, 0, loaded.width, loaded.height).data);
      }
      const png = await new Promise((done) => {
        const reader = new FileReader();
        reader.onload = () => done(reader.result.split(',')[1]);
        reader.readAsDataURL(blob);
      });
      output.push({
        png,
        title: p.title,
        source: p.generationMode,
        ratio: p.aspectRatio,
        width: bitmap.width,
        height: bitmap.height,
        differing,
        publicDifference,
        art: m.baseImageId,
        top: m.topText,
        bottom: m.bottomText,
      });
      bitmap.close();
    }
    return output;
  }, { liveSuggestion, publicPNG: publicFile?.toString('base64') });
  const report = [
    '# 완성 이미지 검증',
    '',
    'Chrome에서 편집기 미리보기와 다시 디코딩한 PNG의 전체 RGBA 픽셀을 비교했습니다. 세 번째 예제는 공개 앱에서 내려받은 파일을 보존하고, 저장된 Gemini 시안으로 로컬에서 재현한 미리보기와도 대조했습니다.',
    '',
    '| 파일 | 유형 | 해상도 | 픽셀 차이 | 개인정보 및 출처 |',
    '|---|---|---:|---:|---|',
  ];
  for (const [i, im] of examples.entries()) {
    const live = i === 2;
    const bytes = live && publicFile ? publicFile : Buffer.from(im.png, 'base64'),
      chunks = [];
    for (let pos = 8; pos + 12 <= bytes.length;) {
      const n = bytes.readUInt32BE(pos);
      chunks.push(bytes.toString('ascii', pos + 4, pos + 8));
      pos += 12 + n;
    }
    assert.equal(im.differing, 0);
    if (live) {
      assert.deepEqual([im.width, im.height, im.source], [1080, 1920, 'ai']);
      assert.equal(digest(bytes), publicHash);
    }
    assert.equal(bytes.readUInt32BE(16), im.width);
    assert.equal(bytes.readUInt32BE(20), im.height);
    assert.ok(!chunks.some((c) => ['eXIf', 'tEXt', 'iTXt', 'zTXt'].includes(c)));
    const file = 'meme-0' + (i + 1) + '.png';
    // Preserve the submitted originals on repeated runs; recreate absent files.
    await writeFile(new URL(file, out), bytes, { flag: 'wx' }).catch((error) => {
      if (error.code !== 'EEXIST') throw error;
    });
    report.push(
      '| [' +
        file +
        '](' +
        file +
        ') | ' +
        ['대학생 클래식', '직장인 예능 자막', '실제 Gemini 추천 POV'][i] +
        ' | ' +
        im.width +
        ' × ' +
        im.height +
        ' | 0 | 자체 일러스트 ' +
        im.art +
        ' 및 가상 문구. EXIF·텍스트 메타데이터 없음. |',
    );
    console.log(file, im.width, im.height, im.differing, im.source);
  }
  report.push(
    '',
    '2026년 12월 8일 공개 GitHub Pages에서 월요일의 마지막 회의를 마치자 새 회의 초대가 온 상황을 문구로 입력했습니다. Gemini가 반환한 5개 시안 중 POV 「' + liveSuggestion.title + '」를 골라 PNG로 내려받았습니다. 본문과 꾸밈 요소는 [실제 시안 JSON](../tests/fixtures/live-gemini-pov.json)에 있습니다. 세 예제 모두 자체 일러스트를 사용했습니다.',
    '',
    '실제 생성 당시 공개 카드·편집기·다운로드는 픽셀 차이 0개였습니다. 이 표는 각 시안을 한 브라우저에서 다시 합성한 미리보기와 내보내기를 비교한 결과입니다. 별도의 로컬 세션에서 세 번째 미리보기와 보관한 공개 다운로드를 비교한 결과는 전체 2,073,600픽셀 중 ' + (examples[2].publicDifference ?? 0).toLocaleString('ko-KR') + '픽셀 차이였습니다.',
    '',
    '공개 다운로드 원본 `meme-03.png`의 SHA-256은 `' + publicHash + '`입니다. 로컬 서버를 실행한 뒤 `node tests/examples.mjs`로 Gemini 호출 없이 검증을 재현할 수 있습니다.',
    '',
  );
  await writeFile(new URL('README.md', out), report.join('\n'));
} finally {
  await browser.close();
}
