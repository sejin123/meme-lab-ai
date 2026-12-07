import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';

// Run npm start first. CHROME_CHANNEL may be set to a locally installed browser.
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const results = [];
try {
  await page.route('**/editor-qa', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/css/style.css"><link rel="stylesheet" href="/css/editor.css"><main id="host"></main>',
    }),
  );
  await page.goto((process.env.TEST_URL || 'http://127.0.0.1:4173') + '/editor-qa');
  const engine = await page.evaluate(async () => {
    const R = await import('/js/render.js'),
      { mountEditor } = await import('/js/editor.js');
    const outcomes = [];
    async function check(name, fn) {
      try {
        await fn();
        outcomes.push([name, true, '']);
      } catch (e) {
        outcomes.push([name, false, String(e.message)]);
      }
    }
    const must = (x, m = '조건 불일치') => {
      if (!x) throw Error(m);
    };
    const rejects = async (fn) => {
      try {
        await fn();
      } catch {
        return true;
      }
      throw Error('오류 입력을 허용함');
    };
    const canvas = () => document.createElement('canvas'),
      cmp = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
    const p = R.createProject({ baseImageId: 'original-02' }),
      c = canvas();
    async function fileOf(w, h, mime = 'image/png') {
      const tmp = canvas();
      tmp.width = w;
      tmp.height = h;
      const ctx = tmp.getContext('2d');
      ctx.fillStyle = '#0c316a';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ffff27';
      ctx.fillRect(0, 0, w / 2, h / 2);
      return new File([await new Promise((r) => tmp.toBlob(r, mime, 0.9))], '실제 파일', { type: mime });
    }
    for (const [w, h, mime] of [
      [1, 1, 'image/png'],
      [80, 70, 'image/jpeg'],
      [6000, 2, 'image/png'],
      [2, 6000, 'image/png'],
    ]) {
      await check('실제 이미지 형식 및 디코딩 ' + w + '×' + h + ' ' + mime, async () => {
        const src = await R.readImage(await fileOf(w, h, mime)),
          im = await R.loadImage(src);
        must(im.naturalWidth > 0 && im.naturalHeight > 0);
      });
    }
    await check('12MB 초과 업로드 거부', () =>
      rejects(() => R.readImage(new File([new Uint8Array(12 * 1024 * 1024 + 1)], 'large.png'))),
    );
    await check('미지원 형식 및 위조 확장자 거부', () =>
      rejects(() => R.readImage(new File(['GIF89a'], 'image.png', { type: 'image/png' }))),
    );
    await check('손상 이미지 디코딩 거부', async () => {
      const f = await fileOf(32, 32),
        bytes = new Uint8Array(await f.arrayBuffer());
      await rejects(() => R.readImage(new File([bytes.slice(0, 24)], 'broken.png')));
    });
    await check('유효 헤더이지만 과도한 픽셀 수 거부', async () => {
      const b = new Uint8Array(await (await fileOf(10, 10)).arrayBuffer());
      new DataView(b.buffer).setUint32(16, 90000);
      await rejects(() => R.readImage(new File([b], 'huge.png')));
    });
    for (const ratio of Object.keys(R.RATIOS)) {
      await check('미리보기와 PNG 픽셀 일치 · ' + ratio, async () => {
        R.setAspect(p, ratio);
        await R.renderProject(c, p);
        const [w, h] = R.RATIOS[ratio],
          b = await createImageBitmap(await R.projectBlob(p));
        const out = canvas();
        out.width = w;
        out.height = h;
        const dest = out.getContext('2d');
        dest.drawImage(b, 0, 0);
        must(b.width === w && b.height === h);
        must(cmp(c.getContext('2d').getImageData(0, 0, w, h).data, dest.getImageData(0, 0, w, h).data));
        b.close();
      });
    }
    await check('빈 문구, 공백, 한글·영문·이모지·태그, 1천 자 및 글자 크기 경계', async () => {
      R.setAspect(p, '1:1');
      for (const [val, size] of [
        ['', 8],
        ['   ', 300],
        ['시험💥 ABC <b>태그</b> $ 2', 80],
        ['긴글'.repeat(500), 300],
      ]) {
        p.elements[0].text = val;
        p.elements[0].size = size;
        await R.renderProject(c, R.validateProject(p));
      }
      p.elements[0].text = '필터를 시험하는 중';
      p.elements[0].size = 65;
    });
    await check('14개 필터 · 원본과 각 픽셀 결과 비교', async () => {
      p.filter = 'original';
      await R.renderProject(c, p);
      const base = c.toDataURL();
      p.filterIntensity = 0.85;
      for (const f of Object.keys(R.FILTERS).slice(1)) {
        p.filter = f;
        await R.renderProject(c, p);
        must(c.toDataURL() !== base, f + ' 효과가 적용되지 않음');
      }
    });
    await check('20개 스티커, 8개 강조 도구, 5종 말풍선 · 합성과 JSON 복원', async () => {
      const q = R.createProject();
      for (const [type, group] of [
        ['sticker', R.STICKERS],
        ['highlight', R.HIGHLIGHTS],
        ['bubble', R.BUBBLES],
      ])
        for (const [i, k] of Object.keys(group).entries()) {
          const el = R.makeLayer(type, k, '대화');
          el.x = 0.1 + (i % 5) * 0.18;
          el.y = 0.12 + Math.floor(i / 5) * 0.18;
          q.elements.push(el);
        }
      await R.renderProject(c, q);
      const original = c.toDataURL();
      await R.renderProject(c, R.validateProject(JSON.parse(JSON.stringify(q))));
      must(c.toDataURL() === original);
    });
    await check('원본 이미지 부재 · 빈 작업 다운로드 거부', async () => {
      const q = R.createProject();
      q.images = [];
      q.elements = [];
      await rejects(() => R.projectBlob(q));
    });
    await check('텍스트만 있는 작업 다운로드 지원', async () => {
      const q = R.createProject();
      q.images = [];
      must((await R.projectBlob(q)).size > 0);
    });
    await check('연속 PNG·JPEG 생성', async () => {
      const q = R.createProject();
      const [a, b] = await Promise.all([
        R.projectBlob(q),
        R.projectBlob(q, { format: 'jpeg', quality: 0.35 }),
      ]);
      must(a.type === 'image/png' && b.type === 'image/jpeg');
    });
    await check('지원하지 않는 레이어·좌표·색상·외부 이미지 거부', async () => {
      for (const mutate of [
        (q) => (q.elements[0].type = 'script'),
        (q) => (q.elements[0].x = 2),
        (q) => (q.elements[0].color = 'red'),
        (q) => (q.images[0].src = 'https://example.invalid/image.png'),
      ]) {
        const q = R.createProject();
        mutate(q);
        await rejects(() => R.validateProject(q));
      }
    });
    await check('가상 대화 · 패러디 표지 보호', async () => {
      const q = R.createProject({ layout: 'chat', topText: '', bottomText: '' });
      await R.renderProject(c, q);
      const before = c
        .getContext('2d')
        .getImageData(0, Math.ceil(c.height * 0.95), c.width, Math.floor(c.height * 0.04)).data;
      const over = R.makeLayer('bubble', 'box', '덮기');
      over.y = 0.98;
      over.w = 1;
      over.h = 0.2;
      over.bg = '#ff0055';
      q.elements.push(over);
      await R.renderProject(c, q);
      must(
        cmp(
          before,
          c.getContext('2d').getImageData(0, Math.ceil(c.height * 0.95), c.width, Math.floor(c.height * 0.04))
            .data,
        ),
      );
    });
    window.ed = mountEditor(document.getElementById('host'), R.createProject(), { onChange() {} });
    window.R = R;
    return outcomes;
  });
  results.push(...engine);
  const act = (label) => page.getByRole('button', { name: label, exact: true }).first().click();
  const tool = (key) => page.locator('[data-tool="' + key + '"]').click();
  const state = () => page.evaluate(() => window.ed.getProject());
  async function ui(name, fn) {
    try {
      await fn();
      results.push([name, true, '']);
    } catch (e) {
      results.push([name, false, String(e.message).split('\n')[0]]);
    }
  }
  await ui('클래식 자막 편집 · 실행 취소와 다시 실행', async () => {
    await page.getByLabel('문구', { exact: true }).fill('주말이 사라졌습니다');
    await page.getByLabel('문구', { exact: true }).blur();
    assert.equal((await state()).elements[0].text, '주말이 사라졌습니다');
    await act('실행 취소');
    assert.equal((await state()).elements[0].text, '교수님: 간단한 과제입니다');
    await act('다시 실행');
    assert.equal((await state()).elements[0].text, '주말이 사라졌습니다');
  });
  for (const [ratio, width, height] of [
    ['1:1', 1080, 1080],
    ['4:5', 1080, 1350],
    ['9:16', 1080, 1920],
    ['16:9', 1920, 1080],
  ]) {
    await ui('편집 화면과 실제 다운로드 PNG의 모든 RGBA 값 일치 · ' + ratio, async () => {
      await page.getByLabel('화면 비율', { exact: true }).selectOption(ratio);
      await act('다운로드');
      const downloadEvent = page.waitForEvent('download');
      await page.locator('dialog.ed-modal[open]').getByRole('button', { name: '이미지 다운로드' }).click();
      const download = await downloadEvent;
      const chunks = [];
      for await (const chunk of await download.createReadStream()) chunks.push(chunk);
      const png = Buffer.concat(chunks);
      assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
      assert.equal(png.readUInt32BE(16), width);
      assert.equal(png.readUInt32BE(20), height);
      const identical = await page.locator('.ed-canvas').evaluate(async (preview, base64) => {
        const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        const decoded = document.createElement('canvas');
        decoded.width = bitmap.width;
        decoded.height = bitmap.height;
        decoded.getContext('2d').drawImage(bitmap, 0, 0);
        bitmap.close();
        if (preview.width !== decoded.width || preview.height !== decoded.height) return false;
        const rgba = (c) => c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        const expected = rgba(preview), actual = rgba(decoded);
        return expected.every((v, i) => v === actual[i]);
      }, png.toString('base64'));
      assert(identical, '편집 화면과 다운로드 PNG의 픽셀이 다릅니다.');
    });
  }
  await page.getByLabel('화면 비율', { exact: true }).selectOption('1:1');
  await ui('10종 한국 예능 프리셋', async () => {
    await tool('style');
    const keys = await page.evaluate(() => Object.keys(R.PRESETS));
    for (const k of keys) {
      await page.locator('.ed-toolbody').getByRole('button', { name: k, exact: true }).last().click();
      assert.equal((await state()).style, 'variety');
    }
  });
  await ui('랜덤 문구와 스타일 적용', async () => {
    await tool('text');
    await act('랜덤 문구 뽑기');
    await act('스타일과 함께 적용');
    assert.notEqual((await state()).elements[0].text, '주말이 사라졌습니다');
  });
  await ui('비교형 밈 · 개별 장면의 이미지·문구·순서·테두리', async () => {
    await tool('layout');
    await act('좌우 비교');
    assert.equal((await state()).images.length, 2);
    await page.getByLabel('비교 프리셋').selectOption('월요일 vs 금요일');
    assert.deepEqual(
      (await state()).elements.slice(0, 2).map((l) => l.text),
      ['월요일', '금요일'],
    );
    await act('2컷 이미지');
    await act('이전 장면');
    await act('상하 비교');
    assert.equal((await state()).layout, 'split-vertical');
  });
  await ui('4컷 만화 · 4개 슬롯·제목·개별 자막', async () => {
    await act('4컷 만화');
    let q = await state();
    assert.equal(q.images.length, 4);
    assert.equal(q.elements.filter((l) => l.type === 'text').length, 4);
    await page.getByLabel('전체 제목').fill('월요일의 네 장면');
    await act('4컷 자막');
    await page.getByLabel('문구', { exact: true }).fill('퇴근!');
    q = await state();
    assert.equal(q.comicTitle, '월요일의 네 장면');
    assert(q.elements.some((l) => l.text === '퇴근!'));
  });
  await ui('대화 전환 취소 시 수정 시각과 작업 보존', async () => {
    await page.getByLabel('문구', { exact: true }).blur();
    const before = await state();
    page.once('dialog', (d) => d.dismiss());
    await act('가상 대화');
    assert.deepEqual(await state(), before);
  });
  await ui('대화형 밈 · 상대 이름·메시지 추가·재정렬·삭제', async () => {
    page.once('dialog', (d) => d.accept());
    await act('가상 대화');
    await page.getByLabel('대화 상대 이름').fill('동료');
    await act('메시지 추가');
    await page.getByLabel('메시지 내용').last().fill('집에 가자');
    await page.getByRole('button', { name: '메시지 위로', exact: true }).last().click();
    assert.equal((await state()).chatMessages[1].text, '집에 가자');
    await page.getByRole('button', { name: '메시지 삭제', exact: true }).first().click();
    assert.equal((await state()).chatMessages.length, 2);
    assert.equal((await state()).chatName, '동료');
  });
  await ui('클릭으로 말풍선·스티커·확대경 추가 및 레이어 순서·복제·삭제', async () => {
    await act('한 장');
    await tool('bubble');
    await act('대화');
    await tool('sticker');
    await act('😂');
    await tool('highlight');
    await act('확대경');
    await act('뒤로');
    assert.equal((await state()).elements.at(-1).kind, 'laugh');
    const before = (await state()).elements.length;
    await act('복제');
    assert.equal((await state()).elements.length, before + 1);
    await act('삭제');
    assert.equal((await state()).elements.length, before);
  });
  await ui('드롭한 손상 파일이 기존 편집 상태를 유지', async () => {
    const before = await state();
    await page.evaluate(() => {
      const dt = new DataTransfer();
      dt.items.add(new File(['not an image'], '잘못된사진.jpg', { type: 'image/jpeg' }));
      document
        .querySelector('.ed-stage')
        .dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: dt }));
    });
    await page.waitForFunction(() => document.querySelector('.ed-status').textContent.includes('PNG'));
    assert.deepEqual(await state(), before);
  });
  await ui('업로드 교체·자르기·배율·드래그·이미지 삭제', async () => {
    await tool('image');
    await act('이미지 1');
    const src = await page.evaluate(() => document.querySelector('.ed-canvas').toDataURL('image/jpeg', 0.7));
    const opening = page.waitForEvent('filechooser');
    await act('이미지 교체');
    await (
      await opening
    ).setFiles({
      name: '교체.jpg',
      mimeType: 'image/jpeg',
      buffer: Buffer.from(src.split(',')[1], 'base64'),
    });
    await page.waitForFunction(() => ed.getProject().images[0].src.startsWith('data:image/jpeg;'));
    await page.getByText('이미지 자르기', { exact: true }).click();
    await page.getByLabel('자르기 너비', { exact: true }).fill('0.60');
    await page.getByLabel('이미지 배율', { exact: true }).fill('1.30');
    assert.equal((await state()).images[0].cropW, 0.6);
    assert.equal((await state()).images[0].scale, 1.3);
    const box = await page.locator('.ed-canvas').boundingBox();
    await page.mouse.move(box.x + box.width * 0.14, box.y + box.height * 0.37);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.23, box.y + box.height * 0.41, { steps: 5 });
    await page.mouse.up();
    assert((await state()).images[0].x > 0.55);
    const n = (await state()).images.length;
    await act('삭제');
    assert.equal((await state()).images.length, n - 1);
  });
  await ui('포인터 드래그 경계 제한 및 키보드 복제·삭제', async () => {
    await tool('text');
    await act('자막 추가');
    const box = await page.locator('.ed-canvas').boundingBox();
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width + 25, box.y + box.height + 20, { steps: 8 });
    await page.mouse.up();
    const last = (await state()).elements.at(-1);
    assert.equal(last.x, 1);
    assert.equal(last.y, 1);
    const n = (await state()).elements.length;
    await page.keyboard.press('Control+d');
    assert.equal((await state()).elements.length, n + 1);
    await page.keyboard.press('Delete');
    assert.equal((await state()).elements.length, n);
  });
  await ui('SNS 미리보기에서 게시 형식 변경과 본문 편집', async () => {
    await act('SNS 미리보기');
    await page.getByLabel('게시 형식').selectOption('9:16');
    await page.waitForFunction(() => document.querySelector('dialog .ed-post canvas')?.height === 1920);
    await page.getByLabel('게시글 본문').fill('금요일의 기록');
    await page.getByLabel('해시태그').fill('#퇴근 #공감');
    await page.getByLabel('해시태그').blur();
    await page.locator('dialog').getByRole('button', { name: '닫기' }).click();
    assert.equal((await state()).caption, '금요일의 기록');
    assert.deepEqual((await state()).hashtags, ['퇴근', '공감']);
  });
  await ui('모바일 360px 가로 넘침 및 캔버스 크기', async () => {
    await page.setViewportSize({ width: 360, height: 760 });
    const width = await page.evaluate(() => [
      document.documentElement.scrollWidth,
      innerWidth,
      document.querySelector('.ed-canvas').getBoundingClientRect().width,
    ]);
    assert(width[0] <= width[1] + 1, '문서 너비 ' + width);
    assert(width[2] > 170, '캔버스가 너무 작음 ' + width);
  });
  await ui('모바일 320px 가로 넘침 방지', async () => {
    await page.setViewportSize({ width: 320, height: 740 });
    const w = await page.evaluate(() => document.documentElement.scrollWidth);
    assert(w <= 320, '320px 뷰포트에서 문서 너비 ' + w + 'px');
  });
  await ui('모바일 도구·속성 패널 접기와 펼치기', async () => {
    for (const cls of ['.ed-shelf', '.ed-inspector']) {
      const section = page.locator(cls);
      await section.getByRole('button', { name: '접기', exact: true }).click();
      assert(await section.evaluate((s) => s.classList.contains('ed-folded')));
      await section.getByRole('button', { name: '펼치기', exact: true }).click();
    }
  });
  await ui('선택 테두리·SNS 안전 가이드 다운로드 제외', async () => {
    const first = await page.locator('.ed-canvas').evaluate((c) => c.toDataURL());
    await page.getByLabel('SNS 안전 영역', { exact: true }).check();
    assert.equal(await page.locator('.ed-canvas').evaluate((c) => c.toDataURL()), first);
  });
} finally {
  await browser.close();
}
const md = [
  '# Canvas 편집기 브라우저 검증',
  '',
  '로컬 Chrome에서 ' +
    results.length +
    '개 검사를 실행했습니다. 업로드 데이터와 API 키를 사용하지 않는 브라우저 내부 검사입니다.',
  '',
  '| 검사와 기대 결과 | 실제 결과 |',
  '|---|---|',
  ...results.map(
    ([n, ok, m]) => '| ' + n + ' | ' + (ok ? 'PASS' : 'FAIL · ' + m.replaceAll('|', '/')) + ' |',
  ),
  '',
].join('\n');
await writeFile(new URL('./editor-results.md', import.meta.url), md);
console.log(md);
if (results.some(([, ok]) => !ok)) process.exitCode = 1;
