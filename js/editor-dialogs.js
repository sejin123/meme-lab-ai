import { RATIOS, setAspect, copy, downloadProject, renderProject, layoutSlots } from './render.js';
import { node, field, button, select, popup } from './editor-ui.js';
import { imageCreditLine } from './ui.js';

export function exportDialog(p, notify) {
  const body = node('div', 'ed-dialog-body'),
    name = node('input'),
    quality = node('input'),
    out = node('output'),
    line = node('div', 'ed-inline');
  name.value = p.title;
  name.maxLength = 100;
  name.required = true;
  quality.type = 'range';
  quality.min = '10';
  quality.max = '100';
  quality.value = '92';
  out.value = '92%';
  quality.oninput = () => (out.value = quality.value + '%');
  line.append(quality, out);
  const qfield = field('JPEG 품질', line),
    format = select(
      { png: 'PNG · 무손실', jpeg: 'JPEG · 압축' },
      'png',
      (v) => (qfield.hidden = v !== 'jpeg'),
    );
  qfield.hidden = true;
  const save = button(
    '이미지 다운로드',
    async () => {
      if (!name.value.trim()) {
        name.focus();
        name.reportValidity();
        return;
      }
      save.disabled = true;
      try {
        await downloadProject(p, {
          filename: name.value.trim(),
          format: format.value,
          quality: Number(quality.value) / 100,
        });
        d.close();
        notify('이미지를 다운로드했습니다.');
      } catch (e) {
        notify(e.message);
        save.disabled = false;
      }
    },
    { cls: 'ed-primary', ico: 'download' },
  );
  body.append(
    node('p', 'ed-note', p.aspectRatio + ' · ' + RATIOS[p.aspectRatio].join(' × ') + ' px'),
    field('파일 이름', name),
    field('파일 형식', format),
    qfield,
    save,
  );
  if (p.layout !== 'chat') {
    const sources = new Set();
    for (const { credit } of p.images.slice(0, layoutSlots(p).length)) {
      if (credit && !sources.has(credit.sourceUrl)) {
        body.append(imageCreditLine(credit));
        sources.add(credit.sourceUrl);
      }
    }
  }
  const d = popup('이미지 다운로드', body);
}
async function clipboard(value, notify) {
  try {
    await navigator.clipboard.writeText(value);
    notify('클립보드에 복사했습니다.');
  } catch {
    notify('클립보드를 사용할 수 없습니다. 입력칸에서 직접 복사해 주세요.');
  }
}
export function socialDialog(p, notify, mutate, requestAI) {
  const body = node('div', 'ed-dialog-body ed-social'),
    c = node('canvas'),
    mock = node('div', 'ed-post'),
    by = node('div', 'ed-by'),
    a = node('textarea'),
    t = node('input');
  by.append(node('b', 'ed-avatar', 'M'), node('strong', '', 'meme.lab'));
  mock.append(by, c);
  const ariaNote = node('p', 'ed-note', 'SNS 게시 화면을 가정한 미리보기입니다.');
  const show = async (ratio) => {
    const view = copy(p);
    setAspect(view, ratio);
    try {
      await renderProject(c, view);
    } catch (e) {
      notify(e.message);
    }
  };
  const selector = select(
    {
      '1:1': '정사각 피드 · 1:1',
      '4:5': '세로 피드 · 4:5',
      '9:16': '스토리 · 9:16',
      '16:9': '가로 게시물 · 16:9',
    },
    p.aspectRatio,
    show,
  );
  a.rows = 3;
  a.maxLength = 1000;
  a.value = p.caption;
  t.value = p.hashtags.map((x) => '#' + x.replace(/^#+/, '')).join(' ');
  t.maxLength = 400;
  a.onchange = () => mutate(() => (p.caption = a.value));
  t.onchange = () =>
    mutate(
      () =>
        (p.hashtags = t.value
          .trim()
          .split(/[\s,#]+/)
          .filter(Boolean)
          .map((s) => s.slice(0, 100))
          .slice(0, 15)),
    );
  const actions = node('div', 'ed-inline');
  actions.append(
    button('본문 복사', () => clipboard(a.value, notify), { ico: 'copy' }),
    button('태그 복사', () => clipboard(t.value, notify), { ico: 'copy' }),
  );
  if (requestAI)
    actions.append(
      button(
        'AI 게시글·태그 추천',
        () => {
          d.close();
          requestAI();
        },
        { ico: 'ai' },
      ),
    );
  body.append(
    field('게시 형식', selector),
    mock,
    ariaNote,
    field('게시글 본문', a),
    field('해시태그', t),
    actions,
  );
  const d = popup('SNS 미리보기', body);
  show(p.aspectRatio);
}
