import { chromium } from 'playwright-core';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const out = new URL('../examples/', import.meta.url);
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' });
try {
  const page = await browser.newPage();
  await page.goto(process.env.MEME_TEST_URL || 'http://127.0.0.1:4173/');
  const examples = await page.evaluate(async () => {
    const { createProject, renderProject, projectBlob, RATIOS } = await import('./js/render.js');
    const { TEMPLATES, CHARACTERS } = await import('./js/catalog.js');
    const { recommendOffline } = await import('./js/rules.js');
    const suggested = recommendOffline({
      text: '팀플 발표 차례에 갑자기 마이크가 켜지는 순간',
      category: 'student',
      humor: '상황극',
      aspectRatio: '9:16',
    });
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
      suggested.memes.find((m) => m.style === 'pov') || suggested.memes.find((m) => m.style === 'reaction'),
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
      let differing = 0;
      for (let i = 0; i < prev.length; i += 4)
        if (
          prev[i] !== exported[i] ||
          prev[i + 1] !== exported[i + 1] ||
          prev[i + 2] !== exported[i + 2] ||
          prev[i + 3] !== exported[i + 3]
        )
          differing++;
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
        art: m.baseImageId,
        top: m.topText,
        bottom: m.bottomText,
      });
      bitmap.close();
    }
    return output;
  });
  const report = [
    '# 완성 이미지 검증',
    '',
    '로컬 Chrome에서 실제 편집기 렌더러와 PNG 내보내기를 실행했습니다. 이미지마다 PNG를 다시 디코딩한 뒤 미리보기의 전체 RGBA 픽셀을 비교했습니다.',
    '',
    '| 파일 | 유형 | 해상도 | 픽셀 차이 | 개인정보 및 출처 |',
    '|---|---|---:|---:|---|',
  ];
  for (const [i, im] of examples.entries()) {
    const bytes = Buffer.from(im.png, 'base64'),
      chunks = [];
    for (let pos = 8; pos + 12 <= bytes.length;) {
      const n = bytes.readUInt32BE(pos);
      chunks.push(bytes.toString('ascii', pos + 4, pos + 8));
      pos += 12 + n;
    }
    assert.equal(im.differing, 0);
    assert.equal(bytes.readUInt32BE(16), im.width);
    assert.equal(bytes.readUInt32BE(20), im.height);
    assert.ok(!chunks.some((c) => ['eXIf', 'tEXt', 'iTXt', 'zTXt'].includes(c)));
    const file = 'meme-0' + (i + 1) + '.png';
    await writeFile(new URL(file, out), bytes);
    report.push(
      '| [' +
        file +
        '](' +
        file +
        ') | ' +
        ['대학생 클래식', '직장인 예능 자막', '규칙 기반 POV'][i] +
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
    '세 번째 이미지는 API 키가 없는 상태에서 규칙 기반 추천으로 생성했습니다. 실제 Gemini 출력은 미검증입니다. 인물 사진이나 사용자 개인정보는 세 예제에 사용하지 않았습니다.',
    '',
  );
  await writeFile(new URL('README.md', out), report.join('\n'));
} finally {
  await browser.close();
}
