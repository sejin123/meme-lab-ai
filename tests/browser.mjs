// Run against a local MEME LAB development server. The Chromium profile is disposable.
import { chromium } from 'playwright-core';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const root = new URL('../', import.meta.url);
const url = process.env.MEME_TEST_URL || 'http://127.0.0.1:4173/';
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome', headless: true });
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  deviceScaleFactor: 1,
  acceptDownloads: true,
});
const page = await ctx.newPage();
page.setDefaultTimeout(6000);
const faults = [];
page.on('pageerror', (error) => faults.push(error.message));
const rows = [];
async function test(input, expected, check) {
  try {
    const result = await check();
    rows.push([input, expected, String(result || expected), 'PASS']);
  } catch (error) {
    rows.push([input, expected, String(error.message).split('\n')[0].slice(0, 220), 'FAIL']);
  }
  console.log(rows.at(-1)[3], input, rows.at(-1)[2]);
}
const clickGenerate = () => page.locator('#generate').click();
try {
  await page.goto(url);
  await page.waitForSelector('#picks .template-card');
  await page.evaluate(() => document.fonts.ready);
  await mkdir(new URL('.qa/', root), { recursive: true });
  await page.screenshot({ path: fileURLToPath(new URL('.qa/home.png', root)) });
  for (const [cond, value] of [
    ['빈 문구', ''],
    ['공백 문구', '   '],
  ])
    await test(cond, '입력 안내, 시안 생성 없음', async () => {
      await page.locator('#prompt').fill(value);
      await clickGenerate();
      assert.match(await page.locator('#form-msg').innerText(), /입력/);
      assert.equal(await page.locator('.result-card').count(), 0);
    });
  await test('1,200자 입력', '입력칸에서 1,000자까지만 허용', async () => {
    await page.locator('#prompt').fill('밈'.repeat(1200));
    assert.equal((await page.locator('#prompt').inputValue()).length, 1000);
  });
  await test(
    '한글·English·emoji·HTML 모양 문구',
    '외부 전송 없이 서로 다른 시안 5개를 Canvas로 합성',
    async () => {
      let external = 0;
      const onRequest = (r) => {
        if (!r.url().startsWith(url) && r.url().startsWith('http')) external++;
      };
      page.on('request', onRequest);
      await page.locator('#prompt').fill('과제 제출 D-1 😵 <b>종강</b>');
      await clickGenerate();
      await page.waitForSelector('.result-card:nth-child(5) canvas');
      assert.equal(await page.locator('.result-card').count(), 5);
      assert.equal(new Set(await page.locator('.result-card h3').allTextContents()).size, 5);
      assert.equal(external, 0);
      page.off('request', onRequest);
    },
  );
  await test('같은 생성 버튼 연속 입력', '한 번에 결과 5개 유지', async () => {
    await page.locator('#create-form').evaluate((f) => {
      f.requestSubmit();
      f.requestSubmit();
    });
    await page.waitForFunction(() => !document.getElementById('generate').disabled);
    assert.equal(await page.locator('.result-card').count(), 5);
  });
  await test('첫 시안 즐겨찾기 → 내 작업 → 새로고침', '저장된 합성 이미지 복원', async () => {
    await page.locator('.result-card').first().getByRole('button', { name: '즐겨찾기' }).click();
    await page.waitForSelector('.result-card button[aria-pressed=true]');
    await page.locator('[data-nav=works]').click();
    await page.waitForSelector('.work-card');
    await page.reload();
    await page.waitForSelector('.work-card canvas');
  });
  await test('저장된 템플릿 이름 변경', '변경한 이름으로 영구 저장', async () => {
    await page.getByRole('button', { name: '이름 변경' }).click();
    await page.locator('#modal input').fill('과제 제출 전');
    await page.locator('#modal button[type=submit]').click();
    await page.waitForFunction(() => document.querySelector('.work-card h3')?.textContent === '과제 제출 전');
  });
  await test('저장한 시안을 편집기로 열기', '실제 편집 Canvas와 작업 이름 복원', async () => {
    await page.getByRole('button', { name: '편집하기' }).click();
    await page.waitForSelector('.ed-canvas');
    assert.equal(await page.getByLabel('작업 이름').inputValue(), '과제 제출 전');
    await page.waitForFunction(() => document.querySelector('.ed-canvas')?.width === 1080);
  });
  await test('SNS 모의 미리보기 및 추천 문구 적용', '본문과 해시태그를 기존 편집 작업에 적용', async () => {
    await page.getByRole('button', { name: 'SNS 미리보기' }).click();
    await page.getByRole('button', { name: 'AI 게시글·태그 추천' }).click();
    await page.waitForSelector('.post-option');
    await page.locator('.post-option button').first().click();
    await page.getByRole('button', { name: 'SNS 미리보기' }).click();
    assert.ok(await page.locator('dialog[open] textarea').inputValue());
    await page.keyboard.press('Escape');
  });
  let backup;
  await test('작업 메뉴에서 JSON 파일 내려받기', '스키마와 자막·이미지를 포함한 파일 생성', async () => {
    await page.getByRole('button', { name: '작업 메뉴' }).click();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'JSON 내보내기' }).click();
    const f = await download;
    assert.match(f.suggestedFilename(), /\.json$/);
    backup = JSON.parse(await readFile(await f.path(), 'utf8'));
    assert.equal(backup.schemaVersion, 1);
    assert.ok(backup.elements.length && backup.images.length);
  });
  async function chooseJSON(raw) {
    await page.getByRole('button', { name: '작업 메뉴' }).click();
    const picking = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'JSON 가져오기' }).click();
    await (
      await picking
    ).setFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(raw) });
  }
  await test(
    '편집기에서 손상된 JSON 파일 선택',
    '사용자에게 오류 표시, 작업 이름과 Canvas 유지',
    async () => {
      const before = await page.locator('.ed-canvas').evaluate((c) => c.toDataURL());
      await chooseJSON('{');
      await page.waitForFunction(() =>
        document.querySelector('.ed-status')?.textContent.includes('JSON 문법'),
      );
      assert.equal(await page.getByLabel('작업 이름').inputValue(), '과제 제출 전');
      assert.equal(await page.locator('.ed-canvas').evaluate((c) => c.toDataURL()), before);
    },
  );
  await test('편집기에서 정상 JSON 파일 선택', '확인 후 백업의 이름·화면 비율 복원', async () => {
    assert.ok(backup);
    backup.title = backup.name = '불러온 JSON 밈';
    backup.aspectRatio = '4:5';
    backup.canvasHeight = 1350;
    await chooseJSON(JSON.stringify(backup));
    await page.locator('#modal').getByRole('button', { name: '불러오기', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.ed-canvas')?.height === 1350);
    assert.equal(await page.getByLabel('작업 이름').inputValue(), '불러온 JSON 밈');
  });
  await test('동일 템플릿 삭제', '명시적 확인 후 목록에서 삭제', async () => {
    await page.locator('[data-nav=works]').click();
    await page.locator('.work-card').getByRole('button', { name: '삭제', exact: true }).click();
    await page.locator('#modal').getByRole('button', { name: '삭제', exact: true }).click();
    await page.waitForSelector('.empty-state');
  });
  const checks = await page.evaluate(async () => {
    const r = await import('./js/render.js'),
      s = await import('./js/storage.js');
    const results = [];
    const must = (condition, txt = '검사가 기대값과 다릅니다.') => {
      if (!condition) throw Error(txt);
    };
    async function run(a, b, fn) {
      try {
        results.push([a, b, (await fn()) || b, 'PASS']);
      } catch (e) {
        results.push([a, b, e.message, 'FAIL']);
      }
    }
    const rejected = async (fn) => {
      try {
        await fn();
      } catch {
        return true;
      }
      return false;
    };
    async function photo(w, h, type = 'image/png') {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d');
      g.fillStyle = '#bc75cf';
      g.fillRect(0, 0, w, h);
      const blob = await new Promise((ok) => c.toBlob(ok, type));
      return new File([blob], 'sample', { type });
    }
    for (const [w, h, type] of [
      [1, 1, 'image/png'],
      [44, 31, 'image/jpeg'],
      [4500, 2, 'image/png'],
      [2, 4500, 'image/png'],
    ])
      await run(w + ' × ' + h + ' ' + type, '실제 헤더와 디코딩 검사 후 비율을 유지해 등록', async () => {
        const src = await r.readImage(await photo(w, h, type));
        const im = await r.loadImage(src);
        must(im.naturalWidth >= 1 && im.naturalHeight >= 1 && src.startsWith('data:' + type));
        must(
          (w === h && im.naturalWidth === im.naturalHeight) ||
            (w > h && im.naturalWidth > im.naturalHeight) ||
            (w < h && im.naturalWidth < im.naturalHeight),
        );
        return im.naturalWidth + ' × ' + im.naturalHeight;
      });
    const p = r.createProject({
      topText: '<b>모의 자막</b> A한글😅',
      bottomText: '마감 5분 전',
      stickers: ['fire'],
    });
    const before = JSON.stringify(p);
    const validFile = await photo(12, 12),
      bytes = new Uint8Array(await validFile.arrayBuffer());
    const invalids = [
      ['지원하지 않는 실제 형식', new File(['Plain text'], 'fake.png', { type: 'image/png' })],
      ['손상된 PNG / 디코딩 실패', new File([bytes.slice(0, 27)], 'broken.png')],
      ['용량 초과', new File([new Uint8Array(12 * 1024 * 1024 + 1)], 'oversize.jpg')],
    ];
    const oversized = bytes.slice();
    new DataView(oversized.buffer).setUint32(16, 40001);
    invalids.push(['헤더가 과도한 해상도를 선언', new File([oversized], 'large.png')]);
    for (const [kind, file] of invalids)
      await run(kind, '잘못된 파일 거부, 기존 작업 보존', async () => {
        must(await rejected(() => r.readImage(file)));
        must(JSON.stringify(p) === before);
      });
    await run('자막 8px·300px·긴 혼합 글자', '지원 범위의 양 끝에서 정상 합성', async () => {
      for (const n of [8, 300]) {
        const q = structuredClone(p);
        q.elements[0].size = n;
        q.elements[0].text = '의미가 긴 String 😴 '.repeat(45);
        r.validateProject(q);
        await r.renderProject(document.createElement('canvas'), q);
      }
    });
    await run('범위를 벗어난 상대 좌표 및 글자 크기', '잘못된 속성이 있는 JSON 거부', async () => {
      for (const [k, v] of [
        ['x', -1],
        ['y', 1.1],
        ['size', 900],
      ]) {
        const q = structuredClone(p);
        q.elements[0][k] = v;
        must(await rejected(() => s.importProject(JSON.stringify(q))));
      }
      must(JSON.stringify(p) === before);
    });
    await run('비율 반복 변경', '해상도와 상대 좌표 유지', async () => {
      const q = structuredClone(p),
        pos = q.elements.map((l) => [l.x, l.y]);
      const c = document.createElement('canvas');
      for (const aspect of ['4:5', '9:16', '16:9', '1:1', '4:5']) {
        r.setAspect(q, aspect);
        await r.renderProject(c, q);
        must(c.width === r.RATIOS[aspect][0] && c.height === r.RATIOS[aspect][1]);
        must(JSON.stringify(pos) === JSON.stringify(q.elements.map((l) => [l.x, l.y])));
      }
    });
    await run('연속 PNG·JPEG 인코딩', '두 PNG의 바이트가 일치하고 JPEG 디코딩 가능', async () => {
      const result = await Promise.all([
        r.projectBlob(p),
        r.projectBlob(p),
        r.projectBlob(p, { format: 'jpeg', quality: 0.37 }),
      ]);
      const dig = async (b) =>
        [...new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer()))].join(',');
      must((await dig(result[0])) === (await dig(result[1])));
      const im = await createImageBitmap(result[2]);
      must(im.width === 1080 && im.height === 1080);
      im.close();
    });
    await run('레이어와 이미지가 없는 작업', '빈 이미지 다운로드 차단', async () => {
      const q = { ...p, images: [], elements: [] };
      must(await rejected(() => r.projectBlob(q)));
    });
    await run('사진 없이 문구만 있는 작업', '텍스트 기반 이미지 다운로드 성공', async () => {
      must((await r.projectBlob({ ...p, images: [] })).size > 1000);
    });
    for (const [name, raw] of [
      ['JSON 문법 손상', '{'],
      ['필수 필드와 자료형 오류', '{"schemaVersion":1,"images":"oops"}'],
    ])
      await run(name, '검증 오류, 저장 상태 보존', async () => {
        const initial = await s.listTemplates();
        must(await rejected(() => s.importProject(raw)));
        must((await s.listTemplates()).length === initial.length);
      });
    await run(
      '사용자 PNG + 특수문구 + 스티커 JSON 왕복',
      '텍스트·픽셀·필터와 사용자 이미지 복원',
      async () => {
        const q = structuredClone(p);
        q.filter = 'grayscale';
        q.images[0] = r.makeImage(await r.readImage(validFile));
        const restored = await s.importProject(JSON.stringify(q));
        must(JSON.stringify(q) === JSON.stringify(restored));
      },
    );
    await run(
      '사용자 템플릿 3개 생성·읽기·수정·삭제',
      '3개 프로젝트 생성 후 실제 IndexedDB 트랜잭션 검증',
      async () => {
        const ids = [];
        for (const name of ['과제 A', '출근 B', 'POV C']) {
          const rec = await s.saveTemplate(p, { name });
          ids.push(rec.id);
        }
        must((await s.listTemplates()).filter((rec) => ids.includes(rec.id)).length === 3);
        await s.saveTemplate({ ...p, filter: 'vintage' }, { id: ids[1], name: '출근 B 수정' });
        must((await s.listTemplates()).find((rec) => rec.id === ids[1]).project.filter === 'vintage');
        for (const id of ids) await s.deleteTemplate(id);
        must(!(await s.listTemplates()).some((rec) => ids.includes(rec.id)));
      },
    );
    return results;
  });
  rows.push(...checks);
  await page.goto(url);
  await page.waitForSelector('#humor .chip');
  await test('추천 카드에서 즉시 다운로드', '실제 PNG 파일 다운로드 이벤트', async () => {
    await page.locator('#random').click();
    await page.waitForSelector('.result-card');
    const wait = page.waitForEvent('download');
    await page.locator('.result-card').first().getByRole('button', { name: 'PNG', exact: true }).click();
    assert.match((await wait).suggestedFilename(), /\.png$/);
  });
  await test('오프라인에서 앱 다시 열기', '캐시된 페이지에서 직접 편집과 규칙 추천 가능', async () => {
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    await ctx.setOffline(true);
    try {
      await page.reload();
      await page.waitForSelector('#humor .chip');
      await page.locator('#random').click();
      await page.waitForSelector('.result-card:nth-child(5) canvas');
      await page.locator('[data-nav=editor]').click();
      await page.waitForSelector('.ed-canvas');
    } finally {
      await ctx.setOffline(false);
    }
  });
  await test('모바일 390px·320px 홈 및 편집기', '가로 스크롤 없이 조작 가능', async () => {
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      for (const key of ['home', 'editor']) {
        await page.locator('[data-nav=' + key + ']').click();
        await page.waitForSelector(key === 'home' ? '#create-form' : '.ed-canvas');
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        assert.ok(overflow <= 1, '가로 넘침 ' + width + 'px / ' + key + ' / ' + overflow);
      }
    }
  });
  await test('브라우저 실행 오류', '처리되지 않은 예외 0건', () => assert.deepEqual(faults, []));
  await test('모바일 업로드와 상황 입력 레이블', '320px에서 두 입력 영역이 겹치지 않음', async () => {
    await page.setViewportSize({ width: 320, height: 810 });
    await page.locator('[data-nav=home]').click();
    await page.locator('#create-form').waitFor({ state: 'visible' });
    const gap = await page.evaluate(
      () =>
        document.querySelector('label[for=prompt]').getBoundingClientRect().top -
        document.getElementById('dropzone').getBoundingClientRect().bottom,
    );
    assert.ok(gap >= 8, '필드 간격 ' + gap);
    return '필드 사이 ' + Math.round(gap) + 'px';
  });
} finally {
  await browser.close();
  const escape = (t) => String(t).replaceAll('|', '／').replaceAll('\n', ' ');
  const report = [
    '# 브라우저 통합 및 극단 입력 테스트',
    '',
    '격리된 Chrome 프로필과 실제 로컬 HTTP 서버에서 실행했습니다. 브라우저의 Canvas, IndexedDB, 다운로드 및 서비스 워커를 사용했습니다. 외부 Gemini 호출은 이 검사에 포함되지 않습니다.',
    '',
    '| 입력 조건 | 기대 결과 | 실제 결과 | 판정 |',
    '|---|---|---|---|',
    ...rows.map((row) => '| ' + row.map(escape).join(' | ') + ' |'),
    '',
  ];
  await writeFile(new URL('tests/test-results.md', root), report.join('\n'));
}
if (rows.some((row) => row[3] === 'FAIL')) process.exitCode = 1;
