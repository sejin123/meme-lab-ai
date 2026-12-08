import {
  createProject,
  validateProject,
  validateProjectImages,
  renderProject,
  readImage,
  loadImage,
  makeLayer,
  makeImage,
  RATIOS,
  FILTERS,
  STYLES,
  FONTS,
  PRESETS,
  HIGHLIGHTS,
  BUBBLES,
  STICKERS,
  ART_IDS,
  LAYOUTS,
  artURL,
  setAspect,
  layoutSlots,
  uid,
  copy,
  clamp,
} from './render.js';
import { node, button, icon, field, select, popup } from './editor-ui.js';
import { imageCreditLine } from './ui.js';
import { exportDialog, socialDialog } from './editor-dialogs.js';
import { CATEGORIES } from './catalog.js';

const tools = {
  image: '이미지',
  text: '자막',
  style: '밈 스타일',
  layout: '레이아웃',
  filter: '필터',
  bubble: '말풍선',
  highlight: '강조 도구',
  sticker: '스티커',
  ai: 'AI 추천',
};
const compare = [
  '이상 vs 현실',
  '기대 vs 실제',
  '계획 vs 결과',
  '출근 전 vs 퇴근 후',
  '월요일 vs 금요일',
  '시험 전 vs 시험 후',
  '남들이 보는 나 vs 실제 나',
];
const typeNames = { text: '자막', bubble: '말풍선', sticker: '스티커', highlight: '강조 도구' };
const list = (cls, ...items) => {
  const e = node('div', cls);
  e.append(...items.filter(Boolean));
  return e;
};
const labelOf = (l) =>
  l?.text?.slice(0, 26) ||
  (l?.type === 'sticker'
    ? STICKERS[l.kind]
    : l?.type === 'highlight'
      ? HIGHLIGHTS[l.kind]
      : typeNames[l?.type]) ||
  '이미지';

export function mountEditor(container, initial, cb = {}) {
  let p = initial ? validateProject(initial) : createProject(),
    selected = p.elements[0]?.id || p.images[0]?.id,
    tool = 'text',
    ready = false,
    zoom = 1,
    guide = false,
    alignGuide = true,
    dead = false;
  let past = [],
    future = [],
    revision = 0,
    drag = null,
    pendingEdit = null,
    statusTimer = 0,
    drawFrame = 0,
    randomCat = 'auto',
    suggestion = null;
  const abort = new AbortController();
  const root = node('section', 'ed-root'),
    banner = node('div', 'ed-banner'),
    canvas = node('canvas', 'ed-canvas'),
    frame = node('div', 'ed-frame'),
    stage = node('div', 'ed-stage'),
    shell = node('div', 'ed-shell');
  const shelf = node('section', 'ed-shelf'),
    props = node('aside', 'ed-inspector'),
    toolBody = node('div', 'ed-toolbody'),
    toolNav = node('div', 'ed-toolnav');
  const title = node('input', 'ed-name'),
    status = node('div', 'ed-status'),
    dim = node('span', 'ed-dim'),
    overlay = node('div', 'ed-overlay'),
    safe = node('div', 'ed-safe'),
    midH = node('div', 'ed-guide-h'),
    midV = node('div', 'ed-guide-v');
  const selection = node('div', 'ed-selection'),
    zoomOut = node('output', 'ed-zoom'),
    center = node('div', 'ed-center'),
    headTools = node('div', 'ed-head-tools');
  const rendering = node('span', 'ed-rendering', '이미지와 글꼴을 준비하는 중…');
  const undo = button('실행 취소', () => travel(-1), { ico: 'undo', compact: true }),
    redo = button('다시 실행', () => travel(1), { ico: 'redo', compact: true });
  const download = button('다운로드', () => ready && exportDialog(copy(p), notify), {
    ico: 'download',
    cls: 'ed-primary',
  });
  function panelTitle(panel, label, ico) {
    const toggle = button(
      panel.classList.contains('ed-folded') ? '펼치기' : '접기',
      () => {
        const closed = panel.classList.toggle('ed-folded');
        toggle.textContent = closed ? '펼치기' : '접기';
        toggle.setAttribute('aria-expanded', String(!closed));
      },
      { cls: 'ed-fold' },
    );
    toggle.setAttribute('aria-expanded', String(!panel.classList.contains('ed-folded')));
    return list('ed-panel-title', icon(ico), node('h3', '', label), toggle);
  }
  function notify(msg) {
    clearTimeout(statusTimer);
    status.textContent = msg;
    status.hidden = false;
    statusTimer = setTimeout(() => (status.hidden = true), 5500);
  }
  function report(e) {
    notify(e?.message || '작업을 완료하지 못했습니다. 다시 시도해 주세요.');
  }
  function call(key, ...args) {
    try {
      return Promise.resolve(cb[key]?.(...args)).catch(report);
    } catch (e) {
      report(e);
    }
  }
  const current = () => p.elements.find((x) => x.id === selected) || p.images.find((x) => x.id === selected);
  const photo = () => p.images.find((x) => x.id === selected);
  const mark = () => copy(p);
  function record(snapshot) {
    past.push(snapshot);
    if (past.length > 35) past.shift();
    future = [];
    updateHistory();
  }
  function updateHistory() {
    undo.disabled = !past.length;
    redo.disabled = !future.length;
  }
  function changed() {
    p.updatedAt = new Date().toISOString();
    p.name = p.title;
    call('onChange', copy(p));
    schedule();
  }
  function commit(fn, refresh = true) {
    finishInput();
    const before = mark();
    fn();
    record(before);
    changed();
    if (refresh) panels();
  }
  function travel(dir) {
    finishInput();
    const from = dir < 0 ? past : future,
      to = dir < 0 ? future : past;
    if (!from.length) return;
    to.push(mark());
    p = from.pop();
    if (!current()) selected = p.elements[0]?.id || p.images[0]?.id;
    title.value = p.title;
    changed();
    panels();
    updateHistory();
  }
  function finishInput() {
    if (pendingEdit) {
      record(pendingEdit);
      pendingEdit = null;
    }
  }
  function editInput(fn) {
    if (!pendingEdit) pendingEdit = mark();
    fn();
    changed();
  }
  function liveText(value, apply, { area = false, max = 1000, label = '' } = {}) {
    const el = node(area ? 'textarea' : 'input');
    el.value = value;
    el.maxLength = max;
    if (area) el.rows = 3;
    if (label) el.setAttribute('aria-label', label);
    el.oninput = () => editInput(() => apply(el.value));
    el.onblur = finishInput;
    return el;
  }
  function range(o, key, label, min, max, step = 1) {
    const r = node('input'),
      v = node('output');
    r.type = 'range';
    r.min = min;
    r.max = max;
    r.step = step;
    r.value = o[key];
    v.value = String(+Number(o[key]).toFixed(2));
    r.setAttribute('aria-label', label);
    r.oninput = () => {
      editInput(() => {
        o[key] = Number(r.value);
        if (o.cropW !== undefined) {
          o.cropX = clamp(o.cropX, 0, 1 - o.cropW);
          o.cropY = clamp(o.cropY, 0, 1 - o.cropH);
          const xx = props.querySelector('[data-crop="cropX"]'),
            yy = props.querySelector('[data-crop="cropY"]');
          if (xx && yy) {
            xx.max = 1 - o.cropW;
            yy.max = 1 - o.cropH;
            xx.value = o.cropX;
            yy.value = o.cropY;
            xx.nextElementSibling.value = +o.cropX.toFixed(2);
            yy.nextElementSibling.value = +o.cropY.toFixed(2);
          }
        }
      });
      v.value = String(+Number(o[key]).toFixed(2));
    };
    r.onchange = finishInput;
    r.onblur = finishInput;
    if (key.startsWith('crop')) r.dataset.crop = key;
    return field(label, list('ed-slider', r, v));
  }
  function color(o, key, label) {
    const c = node('input');
    c.type = 'color';
    c.value = o[key] || '#ffffff';
    c.oninput = () => editInput(() => (o[key] = c.value));
    c.onchange = finishInput;
    c.onblur = finishInput;
    return field(label, c);
  }
  function choices(obj, values, action, btnClass = '') {
    const grid = node('div', 'ed-choices ' + btnClass);
    for (const [k, name] of Object.entries(obj)) {
      const b = button(name, () => action(k), { cls: values === k ? 'is-active' : '' });
      b.setAttribute('aria-pressed', String(values === k));
      grid.append(b);
    }
    return grid;
  }
  function choose(id, tab) {
    finishInput();
    selected = id;
    if (tab) tool = tab;
    panels();
    drawOverlay();
  }
  function shiftItem(arr, id, d) {
    const i = arr.findIndex((x) => x.id === id),
      j = i + d;
    if (i < 0 || j < 0 || j >= arr.length) return;
    commit(() => {
      [arr[i], arr[j]] = [arr[j], arr[i]];
    });
  }
  function addLayer(type, kind = '', text = '') {
    if (p.elements.length >= 100) return notify('요소는 최대 100개까지 추가할 수 있습니다.');
    commit(() => {
      const l = makeLayer(type, kind, text);
      p.elements.push(l);
      selected = l.id;
    });
  }
  function duplicate() {
    const l = current();
    if (!l) return;
    if (l.type ? p.elements.length >= 100 : p.images.length >= 12)
      return notify('요소 수 한도에 도달했습니다.');
    commit(() => {
      const newOne = { ...l, id: uid() };
      if (l.type) {
        newOne.x = clamp(l.x + 0.035, 0, 1);
        newOne.y = clamp(l.y + 0.035, 0, 1);
        p.elements.push(newOne);
      } else p.images.splice(p.images.indexOf(l) + 1, 0, newOne);
      selected = newOne.id;
    });
  }
  function remove() {
    const l = current();
    if (!l) return;
    commit(() => {
      const arr = l.type ? p.elements : p.images;
      arr.splice(arr.indexOf(l), 1);
      selected = arr.at(-1)?.id || p.images[0]?.id;
    });
  }
  function centerItem() {
    const l = current();
    if (l)
      commit(() => {
        l.x = 0.5;
        l.y = 0.5;
      });
  }
  function adjustZoom(change) {
    zoom = clamp(zoom + change, 0.5, 2);
    zoomOut.value = Math.round(zoom * 100) + '%';
    drawOverlay();
  }
  function drawOverlay() {
    const l = current(),
      slots = layoutSlots(p),
      i = p.images.indexOf(l),
      slot = slots[i];
    const box = l?.type
      ? [l.x, l.y, l.w, l.h, l.rotation]
      : slot && p.layout !== 'chat'
        ? [slot[0] + slot[2] / 2, slot[1] + slot[3] / 2, slot[2], slot[3], 0]
        : null;
    selection.hidden = !box;
    if (box) {
      Object.assign(selection.style, {
        left: box[0] * 100 + '%',
        top: box[1] * 100 + '%',
        width: box[2] * 100 + '%',
        height: box[3] * 100 + '%',
        transform: 'translate(-50%,-50%) rotate(' + box[4] + 'deg)',
      });
    }
    safe.hidden = !guide;
    midH.hidden = !alignGuide || !drag || !l || Math.abs(l.y - 0.5) > 0.015;
    midV.hidden = !alignGuide || !drag || !l || Math.abs(l.x - 0.5) > 0.015;
    frame.style.setProperty('--ed-ratio', String(p.canvasWidth / p.canvasHeight));
    frame.style.setProperty('--ed-zoom', String(zoom));
    dim.textContent = p.canvasWidth + ' × ' + p.canvasHeight + ' px';
  }
  function schedule() {
    drawOverlay();
    download.disabled = true;
    download.title = '이미지와 글꼴을 준비하고 있습니다.';
    rendering.hidden = false;
    ready = false;
    revision++;
    if (drawFrame) return;
    drawFrame = requestAnimationFrame(async () => {
      drawFrame = 0;
      const seq = revision;
      try {
        await renderProject(canvas, p);
        if (seq === revision && !dead) {
          ready = true;
          download.disabled = false;
          download.title = '이미지 다운로드';
          rendering.hidden = true;
        }
      } catch (e) {
        if (seq === revision && !dead) {
          rendering.hidden = true;
          report(e);
        }
      }
    });
  }
  function panels() {
    if (!current()) selected = null;
    for (const b of toolNav.children) {
      const active = b.dataset.tool === tool;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-pressed', String(active));
    }
    toolBody.replaceChildren(node('h3', 'ed-section-title', tools[tool]));
    if (tool === 'image') imageTools();
    if (tool === 'text') textTools();
    if (tool === 'style') styleTools();
    if (tool === 'layout') layoutTools();
    if (tool === 'filter')
      toolBody.append(
        choices(FILTERS, p.filter, (k) =>
          commit(() => {
            p.filter = k;
            if (p.filterIntensity === 0) p.filterIntensity = 1;
          }),
        ),
        range(p, 'filterIntensity', '필터 강도', 0, 1, 0.01),
      );
    if (tool === 'bubble')
      toolBody.append(
        choices(BUBBLES, '', (k) =>
          addLayer('bubble', k, k === 'thought' ? '(내 속마음)' : '한마디 해볼까?'),
        ),
      );
    if (tool === 'highlight') toolBody.append(choices(HIGHLIGHTS, '', (k) => addLayer('highlight', k)));
    if (tool === 'sticker')
      toolBody.append(choices(STICKERS, '', (k) => addLayer('sticker', k), 'ed-stickers'));
    if (tool === 'ai')
      toolBody.append(
        node('p', 'ed-note', '현재 작업을 바탕으로 문구와 스타일 시안을 추천받을 수 있어요.'),
        button('밈 추천 열기', () => call('onAI', copy(p)), { ico: 'ai', cls: 'ed-purple' }),
      );
    paintProps();
    ratioSelect.value = p.aspectRatio;
    drawOverlay();
  }
  function textTools() {
    toolBody.append(
      button('자막 추가', () => addLayer('text', '', '새 자막'), { ico: 'add', cls: 'ed-purple' }),
    );
    const entries = node('div', 'ed-layerlist');
    for (const l of p.elements.filter((l) => l.type === 'text'))
      entries.append(
        button(l.text || '빈 자막', () => choose(l.id), {
          ico: 'text',
          cls: l.id === selected ? 'is-active' : '',
        }),
      );
    toolBody.append(entries, node('h4', '', '랜덤 문구'));
    const categories = {
      auto: '전체 카테고리',
      ...Object.fromEntries(CATEGORIES.map((c) => [c.id, c.label])),
    };
    toolBody.append(
      field(
        '추천 카테고리',
        select(categories, randomCat, (v) => {
          randomCat = v;
          suggestion = null;
          panels();
        }),
      ),
      button('랜덤 문구 뽑기', async () => {
        try {
          const { randomTemplate } = await import('./rules.js');
          suggestion = randomTemplate(randomCat);
          panels();
        } catch (e) {
          report(e);
        }
      }),
    );
    if (suggestion) {
      const text = [suggestion.topText, suggestion.bottomText].filter(Boolean).join(' / ');
      const preview = node('p', 'ed-note', text);
      toolBody.append(
        preview,
        button('문구 복사', async () => {
          try {
            await navigator.clipboard.writeText(text);
            notify('문구를 복사했습니다.');
          } catch {
            notify('문구를 선택해서 직접 복사해 주세요.');
          }
        }),
        button('문구만 적용', () => applySuggestion(false)),
        button('스타일과 함께 적용', () => applySuggestion(true)),
      );
    }
  }
  function applySuggestion(withStyle) {
    if (!suggestion) return;
    const rec = createProject({ ...suggestion, aspectRatio: p.aspectRatio });
    const recText = rec.elements.filter((l) => l.type === 'text');
    const existing = p.elements.filter((l) => l.type === 'text');
    if (p.elements.length + Math.max(0, recText.length - existing.length) > 100)
      return notify('요소를 삭제한 뒤 다시 시도해 주세요.');
    commit(() => {
      recText.forEach((l, i) => {
        const target = existing[i];
        if (!target) {
          p.elements.push(l);
          return;
        }
        if (withStyle) Object.assign(target, l, { id: target.id });
        else target.text = l.text;
      });
      if (withStyle) {
        p.style = rec.style;
        p.filter = rec.filter;
        p.filterIntensity = rec.filterIntensity;
      }
      selected = p.elements.find((l) => l.type === 'text')?.id;
    });
  }
  function applyStyle(key) {
    commit(() => {
      p.style = key;
      const fresh = createProject({ style: key, topText: '상단', bottomText: '하단' }).elements;
      const texts = p.elements.filter((l) => l.type === 'text');
      if (texts.length === 0) {
        p.elements.push(...fresh);
        selected = fresh[0].id;
      } else
        texts.forEach((l, i) => {
          for (const k of [
            'font',
            'size',
            'color',
            'stroke',
            'strokeWidth',
            'bg',
            'shadow',
            'weight',
            'spacing',
            'rotation',
            'align',
          ])
            l[k] = fresh[i % 2][k];
          if (key === 'classic' && i < 2) {
            l.x = 0.5;
            l.y = i ? 0.86 : 0.13;
          }
        });
    });
  }
  function styleTools() {
    toolBody.append(choices(STYLES, p.style, applyStyle), node('h4', '', '한국 예능 자막'));
    const grid = node('div', 'ed-choices');
    Object.entries(PRESETS).forEach(([k, settings]) =>
      grid.append(
        button(k, () =>
          commit(() => {
            let l = current();
            if (!l || l.type !== 'text') l = p.elements.find((v) => v.type === 'text');
            if (!l) {
              if (p.elements.length >= 100) return;
              l = makeLayer('text', '', '새 예능 자막');
              p.elements.push(l);
            }
            Object.assign(
              l,
              { ...makeLayer('text'), id: l.id, text: l.text, x: l.x, y: l.y, w: l.w, h: l.h },
              settings,
            );
            selected = l.id;
            p.style = 'variety';
          }),
        ),
      ),
    );
    toolBody.append(grid);
  }
  async function importPhotos(files, mode, targetId = selected) {
    const all = Array.from(files || []);
    if (!all.length) return;
    if (mode === 'add' && p.images.length + all.length > 12)
      return notify('이미지는 최대 12장까지 등록할 수 있습니다.');
    const beforeProject = p;
    try {
      const sources = [];
      for (const f of mode === 'add' ? all : all.slice(0, 1)) sources.push(await readImage(f));
      if (dead || p !== beforeProject) return;
      if (mode === 'add' && p.images.length + sources.length > 12)
        return notify('이미지는 최대 12장까지 등록할 수 있습니다.');
      if (mode === 'replace' && !p.images.some((im) => im.id === targetId)) return;
      commit(() => {
        if (mode === 'profile') p.chatProfile = sources[0];
        else if (mode === 'replace') {
          const im = p.images.find((v) => v.id === targetId);
          if (!im) return;
          Object.assign(im, makeImage(sources[0]), { id: targetId });
          delete im.credit;
          selected = im.id;
        } else {
          const ims = sources.map(makeImage);
          if (p.layout === 'single') {
            p.images.unshift(...ims);
          } else p.images.push(...ims);
          selected = ims[0].id;
        }
      });
    } catch (e) {
      report(e);
    }
  }
  function pickFile(mode) {
    const f = node('input');
    f.type = 'file';
    f.accept = 'image/png,image/jpeg';
    f.multiple = mode === 'add';
    f.onchange = () => importPhotos(f.files, mode);
    f.click();
  }
  function imageTools() {
    toolBody.append(
      button('이미지 등록', () => pickFile('add'), { ico: 'upload', cls: 'ed-purple' }),
      node('p', 'ed-note', 'PNG·JPEG, 파일당 최대 12MB. 작업 화면으로 끌어 놓아도 됩니다.'),
    );
    const grid = node('div', 'ed-photo-grid');
    p.images.forEach((im, i) => {
      const b = button('이미지 ' + (i + 1), () => choose(im.id), {
          compact: true,
          cls: im.id === selected ? 'is-active' : '',
        }),
        img = node('img');
      img.alt = '';
      img.src = ART_IDS.includes(im.src) ? artURL(im.src) : im.src;
      b.append(img, node('span', '', String(i + 1)));
      grid.append(b);
    });
    toolBody.append(grid, node('h4', '', '기본 일러스트'));
    const art = node('div', 'ed-art-grid');
    for (const [i, id] of ART_IDS.entries()) {
      const b = button(
          '일러스트 ' + (i + 1) + ' 적용',
          () =>
            commit(() => {
              const im = photo() || p.images[0];
              if (im) {
                Object.assign(im, makeImage(id), { id: im.id });
                delete im.credit;
                selected = im.id;
              } else {
                const v = makeImage(id);
                p.images.push(v);
                selected = v.id;
              }
            }),
          { compact: true },
        ),
        img = node('img');
      img.src = artURL(id);
      img.alt = '';
      img.loading = 'lazy';
      b.append(img);
      art.append(b);
    }
    toolBody.append(art);
  }
  function ensureLayout(k) {
    p.layout = k;
    if (k === 'chat') return;
    const slots = layoutSlots(p);
    if (slots.length > 1) {
      if (!p.images.length) p.images.push(makeImage());
      const starting = p.images.slice();
      while (p.images.length < slots.length)
        p.images.push({ ...starting[p.images.length % starting.length], id: uid() });
      const texts = p.elements.filter((l) => l.type === 'text');
      slots.forEach(([x, y, w, h], i) => {
        let l = texts[i];
        if (!l && p.elements.length < 100) {
          l = makeLayer('text', '', k === 'comic' ? i + 1 + '번째 장면' : i ? '현실' : '이상');
          p.elements.push(l);
        }
        if (l) {
          l.x = x + w / 2;
          l.y = y + h * 0.82;
          l.w = w * 0.92;
          l.h = h * 0.27;
        }
      });
    } else {
      p.elements
        .filter((l) => l.type === 'text')
        .slice(0, 2)
        .forEach((l, i) => {
          l.x = 0.5;
          l.y = i ? 0.86 : 0.13;
          l.w = 0.88;
          l.h = 0.18;
        });
    }
  }
  function layoutTools() {
    toolBody.append(
      choices(LAYOUTS, p.layout, (k) => {
        if (k === p.layout) return;
        const discard = k === 'chat' && p.elements.length > 0;
        if (
          discard &&
          !window.confirm(
            '기존 자막과 장식을 지우고 대화 레이아웃으로 전환할까요? 실행 취소로 복원할 수 있습니다.',
          )
        )
          return;
        commit(() => {
          if (discard) {
            p.elements = [];
            selected = null;
          }
          ensureLayout(k);
        });
      }),
      color(p, 'background', '배경·구분선 색'),
    );
    if (p.layout === 'chat') {
      chatTools();
      return;
    }
    if (p.layout === 'single') return;
    if (p.layout === 'comic')
      toolBody.append(
        field(
          '전체 제목',
          liveText(p.comicTitle, (v) => (p.comicTitle = v), { max: 120 }),
        ),
      );
    else {
      const s = select(
        Object.fromEntries([['', '비교 문구 선택'], ...compare.map((s) => [s, s])]),
        '',
        (name) => {
          if (!name) return;
          commit(() => {
            ensureLayout(p.layout);
            p.elements
              .filter((v) => v.type === 'text')
              .slice(0, 2)
              .forEach((v, i) => (v.text = name.split(' vs ')[i]));
          });
        },
      );
      toolBody.append(field('비교 프리셋', s));
    }
    toolBody.append(range(p, 'gutter', '칸 사이 여백', 0, 80), range(p, 'border', '칸 테두리', 0, 40));
    const n = layoutSlots(p).length,
      entries = node('div', 'ed-layerlist');
    toolBody.append(node('h4', '', '장면별 편집'));
    for (let i = 0; i < n; i++) {
      const im = p.images[i],
        txt = p.elements.filter((l) => l.type === 'text')[i];
      const b = button(
        i + 1 + '컷 이미지',
        () => {
          if (im) choose(im.id);
          else pickFile('add');
        },
        { ico: 'image' },
      );
      const sub = button(
        i + 1 + '컷 자막',
        () => {
          if (txt) choose(txt.id);
          else addLayer('text', '', '새 장면');
        },
        { ico: 'text' },
      );
      entries.append(list('ed-inline', b, sub));
    }
    toolBody.append(entries);
  }
  function chatTools() {
    toolBody.append(
      field(
        '대화 상대 이름',
        liveText(p.chatName, (v) => (p.chatName = v), { max: 120 }),
      ),
      button('프로필 이미지 변경', () => pickFile('profile'), { ico: 'image' }),
      list('ed-duo', color(p, 'chatLeft', '왼쪽 말풍선'), color(p, 'chatRight', '오른쪽 말풍선')),
    );
    p.chatMessages.forEach((m, i) => {
      const side = select({ left: '왼쪽', right: '오른쪽' }, m.side, (v) => commit(() => (m.side = v)));
      const t = liveText(m.time, (v) => (m.time = v), { max: 8, label: '메시지 시간' });
      const msg = node('div', 'ed-msg');
      msg.append(
        node('b', '', String(i + 1) + '번째 메시지'),
        list('ed-duo', side, t),
        liveText(m.text, (v) => (m.text = v), { area: true, max: 350, label: '메시지 내용' }),
        list(
          'ed-inline',
          button('메시지 위로', () => shiftItem(p.chatMessages, m.id, -1), { ico: 'up', compact: true }),
          button('메시지 아래로', () => shiftItem(p.chatMessages, m.id, 1), { ico: 'down', compact: true }),
          button('메시지 삭제', () => commit(() => p.chatMessages.splice(i, 1)), {
            ico: 'trash',
            compact: true,
          }),
        ),
      );
      toolBody.append(msg);
    });
    toolBody.append(
      button(
        '메시지 추가',
        () =>
          p.chatMessages.length < 20
            ? commit(() =>
                p.chatMessages.push({ id: uid(), side: 'right', text: '새 메시지', time: '13:07' }),
              )
            : notify('메시지는 최대 20개입니다.'),
        { ico: 'add' },
      ),
    );
  }
  function paintProps() {
    const l = current();
    props.replaceChildren(panelTitle(props, '상세 설정', 'settings'));
    const layerSelector = node('select');
    layerSelector.setAttribute('aria-label', '편집할 요소');
    const placeholder = new Option('요소 선택', '');
    layerSelector.add(placeholder);
    p.images.forEach((im, i) => layerSelector.add(new Option('이미지 ' + (i + 1), im.id)));
    p.elements.forEach((l, i) => layerSelector.add(new Option(i + 1 + ' · ' + labelOf(l), l.id)));
    layerSelector.value = selected || '';
    layerSelector.onchange = () => choose(layerSelector.value);
    props.append(layerSelector);
    if (!l) {
      props.append(node('p', 'ed-note', '캔버스에서 요소를 선택하면 여기에서 수정할 수 있어요.'));
      return;
    }
    const isImg = !l.type,
      arr = isImg ? p.images : p.elements;
    const actions = list(
      'ed-item-actions',
      button('가운데 정렬', centerItem, { ico: 'center', compact: true }),
      button('복제', duplicate, { ico: 'copy', compact: true }),
      button('삭제', remove, { ico: 'trash', compact: true }),
    );
    props.append(actions);
    if (isImg) {
      const at = p.images.indexOf(l);
      props.append(
        node('h4', '', '이미지 ' + (at + 1)),
        button('이미지 교체', () => pickFile('replace'), { ico: 'upload' }),
      );
      if (l.credit) props.append(imageCreditLine(l.credit));
      if (p.layout === 'single' && at > 0)
        props.append(
          button(
            '캔버스에 표시',
            () =>
              commit(() => {
                p.images.splice(at, 1);
                p.images.unshift(l);
              }),
            { ico: 'eye' },
          ),
        );
      props.append(range(l, 'scale', '이미지 배율', 0.1, 5, 0.01));
    } else {
      if (l.type === 'text' || l.type === 'bubble') {
        props.append(
          field(
            '문구',
            liveText(
              l.text,
              (v) => {
                l.text = v;
                const opt = Array.from(layerSelector.options).find((o) => o.value === l.id);
                if (opt) opt.textContent = labelOf(l);
              },
              { area: true },
            ),
          ),
          field(
            '글꼴',
            select(FONTS, l.font, (v) => commit(() => (l.font = v))),
          ),
          list(
            'ed-duo',
            field(
              '굵기',
              select({ 400: '보통', 700: '굵게', 800: '아주 굵게', 900: '가장 굵게' }, l.weight, (v) =>
                commit(() => (l.weight = Number(v))),
              ),
            ),
            field(
              '정렬',
              select({ left: '왼쪽', center: '가운데', right: '오른쪽' }, l.align, (v) =>
                commit(() => (l.align = v)),
              ),
            ),
          ),
          range(l, 'size', '글자 크기', 8, 300),
          list('ed-duo', color(l, 'color', '글자 색'), color(l, 'stroke', '외곽선 색')),
          range(l, 'strokeWidth', '외곽선 두께', 0, 32),
        );
        const textMore = node('details', 'ed-details');
        textMore.append(
          node('summary', '', '자간 · 행간 · 효과'),
          range(l, 'spacing', '자간', -4, 16, 0.5),
          range(l, 'lineHeight', '행간', 0.8, 2.3, 0.01),
          color(l, 'bg', '자막 배경'),
          button('자막 배경 해제', () => commit(() => (l.bg = ''))),
        );
        const shadow = node('input');
        shadow.type = 'checkbox';
        shadow.checked = l.shadow;
        shadow.onchange = () => commit(() => (l.shadow = shadow.checked));
        textMore.append(field('그림자', shadow));
        props.append(textMore);
        if (l.type === 'bubble')
          props.append(
            field(
              '꼬리 방향',
              select({ left: '왼쪽', right: '오른쪽', none: '없음' }, l.tail, (v) =>
                commit(() => (l.tail = v)),
              ),
            ),
          );
      } else if (l.type === 'highlight')
        props.append(color(l, 'color', '선 색'), range(l, 'strokeWidth', '선 굵기', 1, 32));
      props.append(range(l, 'w', '가로 크기', 0.02, 1, 0.01), range(l, 'h', '세로 크기', 0.02, 1, 0.01));
    }
    props.append(range(l, 'rotation', '회전 각도', -180, 180), range(l, 'opacity', '불투명도', 0, 1, 0.01));
    const coords = node('details', 'ed-details');
    coords.append(
      node('summary', '', '정밀 위치 조절'),
      range(l, 'x', '가로 위치', 0, 1, 0.001),
      range(l, 'y', '세로 위치', 0, 1, 0.001),
    );
    props.append(coords);
    if (isImg) {
      const crop = node('details', 'ed-details');
      crop.append(
        node('summary', '', '이미지 자르기'),
        range(l, 'cropW', '자르기 너비', 0.02, 1, 0.01),
        range(l, 'cropH', '자르기 높이', 0.02, 1, 0.01),
        range(l, 'cropX', '왼쪽 시작점', 0, 1 - l.cropW, 0.01),
        range(l, 'cropY', '위 시작점', 0, 1 - l.cropH, 0.01),
        button('원본 비율로 복원', () =>
          commit(() =>
            Object.assign(l, { cropW: 1, cropH: 1, cropX: 0, cropY: 0, scale: 1, x: 0.5, y: 0.5 }),
          ),
        ),
      );
      props.append(crop);
    }
    const order = list(
      'ed-inline',
      button(isImg ? '이전 장면' : '뒤로', () => shiftItem(arr, l.id, -1), { ico: 'down' }),
      button(isImg ? '다음 장면' : '앞으로', () => shiftItem(arr, l.id, 1), { ico: 'up' }),
    );
    order.firstChild.disabled = arr[0] === l;
    order.lastChild.disabled = arr.at(-1) === l;
    props.append(node('h4', '', isImg ? '이미지 순서' : '레이어 순서'), order);
    if (p.images.length) props.append(button('이미지에서 색 추출', samplePalette, { ico: 'filter' }));
  }
  async function samplePalette() {
    try {
      const im = await loadImage((photo() || p.images[0]).src),
        c = node('canvas');
      c.width = 48;
      c.height = 48;
      const ctx = c.getContext('2d');
      ctx.drawImage(im, 0, 0, 48, 48);
      const a = ctx.getImageData(0, 0, 48, 48).data,
        bins = new Map();
      for (let i = 0; i < a.length; i += 4) {
        if (a[i + 3] < 128) continue;
        const key = [a[i] >> 5, a[i + 1] >> 5, a[i + 2] >> 5].join(','),
          b = bins.get(key) || [0, 0, 0, 0];
        b[0]++;
        b[1] += a[i];
        b[2] += a[i + 1];
        b[3] += a[i + 2];
        bins.set(key, b);
      }
      const body = node('div', 'ed-dialog-body'),
        grid = node('div', 'ed-swatches'),
        l = current(),
        use = !!l?.type;
      const target = select(
        use ? { layer: '선택 요소 색', bg: '캔버스 배경' } : { bg: '캔버스 배경' },
        use ? 'layer' : 'bg',
        () => {},
      );
      const d = popup('이미지 대표 색', body);
      body.append(field('적용할 곳', target), grid);
      for (const bin of [...bins.values()].sort((a, b) => b[0] - a[0]).slice(0, 6)) {
        const hex =
          '#' +
          bin
            .slice(1)
            .map((v) =>
              Math.round(v / bin[0])
                .toString(16)
                .padStart(2, '0'),
            )
            .join('');
        const b = button(hex, () => {
          d.close();
          commit(() => (target.value === 'layer' && l ? (l.color = hex) : (p.background = hex)));
        });
        const sw = node('i');
        sw.style.backgroundColor = hex;
        b.prepend(sw);
        grid.append(b);
      }
      if (!bins.size) body.append(node('p', 'ed-note', '불투명한 색상 픽셀이 없습니다.'));
    } catch (e) {
      report(e);
    }
  }
  function point(e) {
    const rect = canvas.getBoundingClientRect();
    return { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height };
  }
  function hit(pt) {
    for (let i = p.elements.length - 1; i >= 0; i--) {
      const l = p.elements[i],
        x = (pt.x - l.x) * p.canvasWidth,
        y = (pt.y - l.y) * p.canvasHeight,
        a = (-l.rotation * Math.PI) / 180;
      if (
        Math.abs(x * Math.cos(a) - y * Math.sin(a)) <= (l.w * p.canvasWidth) / 2 &&
        Math.abs(x * Math.sin(a) + y * Math.cos(a)) <= (l.h * p.canvasHeight) / 2
      )
        return { l, sx: 1, sy: 1 };
    }
    if (p.layout === 'chat') return null;
    const slots = layoutSlots(p),
      idx = slots.findIndex(([x, y, w, h]) => pt.x >= x && pt.x <= x + w && pt.y >= y && pt.y <= y + h);
    if (idx < 0 || !p.images.length) return null;
    return { l: p.images[idx % p.images.length], sx: slots[idx][2], sy: slots[idx][3] };
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || drag) return;
    const pt = point(e),
      target = hit(pt);
    if (!target) {
      choose(null);
      return;
    }
    const l = target.l;
    choose(l.id);
    drag = { ...target, id: e.pointerId, pt, x: l.x, y: l.y, before: mark(), moved: false };
    canvas.setPointerCapture(e.pointerId);
    canvas.focus({ preventScroll: true });
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const pt = point(e),
      dx = (pt.x - drag.pt.x) / drag.sx,
      dy = (pt.y - drag.pt.y) / drag.sy;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 0.003) return;
    drag.moved = true;
    let x = clamp(drag.x + dx, 0, 1),
      y = clamp(drag.y + dy, 0, 1);
    if (alignGuide) {
      if (Math.abs(x - 0.5) < 0.009) x = 0.5;
      if (Math.abs(y - 0.5) < 0.009) y = 0.5;
    }
    drag.l.x = x;
    drag.l.y = y;
    schedule();
  });
  function endDrag(e) {
    if (!drag || drag.id !== e.pointerId) return;
    const was = drag;
    drag = null;
    if (was.moved) {
      record(was.before);
      changed();
      panels();
    } else drawOverlay();
  }
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('lostpointercapture', endDrag);
  document.addEventListener(
    'keydown',
    (e) => {
      if (
        dead ||
        !root.isConnected ||
        root.closest('[hidden]') ||
        document.querySelector('dialog[open]') ||
        e.isComposing ||
        e.target.closest('input,textarea,select,[contenteditable="true"]')
      )
        return;
      const mod = e.ctrlKey || e.metaKey,
        key = e.key.toLowerCase(),
        l = current();
      if (mod && key === 'z') {
        e.preventDefault();
        travel(e.shiftKey ? 1 : -1);
      } else if (mod && key === 'd') {
        e.preventDefault();
        duplicate();
      } else if (key === 'delete' && l) {
        e.preventDefault();
        remove();
      } else if (key.startsWith('arrow') && l) {
        e.preventDefault();
        const d = e.shiftKey ? 0.02 : 0.002;
        commit(() => {
          l.x = clamp(l.x + (key === 'arrowleft' ? -d : key === 'arrowright' ? d : 0), 0, 1);
          l.y = clamp(l.y + (key === 'arrowup' ? -d : key === 'arrowdown' ? d : 0), 0, 1);
        });
      }
    },
    { signal: abort.signal },
  );
  for (const t of ['dragover', 'dragenter'])
    stage.addEventListener(t, (e) => {
      e.preventDefault();
      stage.classList.add('is-drop');
    });
  stage.addEventListener('dragleave', () => stage.classList.remove('is-drop'));
  stage.addEventListener('drop', (e) => {
    e.preventDefault();
    stage.classList.remove('is-drop');
    tool = 'image';
    importPhotos(e.dataTransfer.files, 'add');
  });
  function reset() {
    if (!window.confirm('현재 작업을 기본 밈으로 초기화할까요? 실행 취소로 복원할 수 있습니다.')) return;
    commit(() => {
      p = createProject();
      selected = p.elements[0]?.id;
      title.value = p.title;
      tool = 'text';
    });
  }
  async function loadJSON() {
    try {
      const raw = await cb.onImportJSON?.();
      if (raw && !dead) {
        const next = validateProject(raw);
        await validateProjectImages(next);
        if (!dead) setProject(next);
      }
    } catch (e) {
      report(e);
    }
  }
  function moreMenu() {
    const body = node('div', 'ed-dialog-body'),
      d = popup('작업 메뉴', body);
    const action = (txt, fn, ico) =>
      button(
        txt,
        () => {
          d.close();
          fn();
        },
        { ico },
      );
    body.append(
      action('JSON 내보내기', () => call('onExportJSON', copy(p)), 'download'),
      action('JSON 가져오기', loadJSON, 'upload'),
      action('작업 초기화', reset, 'trash'),
    );
  }
  function social() {
    socialDialog(p, notify, commit, cb.onAI ? () => call('onAI', copy(p), 'caption') : null);
  }
  function setProject(next) {
    const valid = validateProject(next);
    commit(() => {
      p = valid;
      selected = p.elements[0]?.id || p.images[0]?.id;
      title.value = p.title;
    });
  }
  const titleWrap = node('div', 'ed-heading');
  title.value = p.title;
  title.maxLength = 120;
  title.setAttribute('aria-label', '작업 이름');
  title.oninput = () => editInput(() => (p.title = title.value));
  title.onblur = () => {
    if (!title.value.trim()) {
      title.value = '나의 밈';
      editInput(() => (p.title = title.value));
    }
    finishInput();
  };
  titleWrap.append(node('h1', '', '밈 편집실'), title);
  headTools.append(
    button('템플릿 저장', () => call('onSave', copy(p)), { ico: 'save' }),
    button('SNS 미리보기', social, { ico: 'eye' }),
    download,
    button('작업 메뉴', moreMenu, { ico: 'more', compact: true }),
  );
  banner.append(titleWrap, headTools);
  for (const [key, text] of Object.entries(tools)) {
    const b = button(
      text,
      () => {
        finishInput();
        tool = key;
        panels();
      },
      { ico: key },
    );
    b.dataset.tool = key;
    toolNav.append(b);
  }
  shelf.append(panelTitle(shelf, '편집 도구', 'layers'), toolNav, toolBody);
  const ratioSelect = select(Object.fromEntries(Object.keys(RATIOS).map((k) => [k, k])), p.aspectRatio, (r) =>
    commit(() => setAspect(p, r)),
  );
  ratioSelect.setAttribute('aria-label', '화면 비율');
  const canvasTop = list(
    'ed-canvas-toolbar',
    list('ed-inline', node('b', '', '캔버스'), ratioSelect),
    list('ed-inline', undo, redo),
  );
  safe.append(node('span', '', 'SNS 안전 영역'));
  safe.hidden = true;
  midH.hidden = true;
  midV.hidden = true;
  overlay.append(safe, midH, midV, selection);
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', '편집 캔버스. 요소를 선택하고 드래그하거나 방향키로 위치를 조절하세요.');
  frame.append(canvas, overlay);
  stage.append(frame);
  const guideBox = node('input'),
    alignBox = node('input');
  guideBox.type = 'checkbox';
  guideBox.onchange = () => {
    guide = guideBox.checked;
    drawOverlay();
  };
  alignBox.type = 'checkbox';
  alignBox.checked = alignGuide;
  alignBox.onchange = () => {
    alignGuide = alignBox.checked;
    drawOverlay();
  };
  const zoomControls = list(
    'ed-inline',
    button('축소', () => adjustZoom(-0.1), { ico: 'minus', compact: true }),
    zoomOut,
    button('확대', () => adjustZoom(0.1), { ico: 'add', compact: true }),
  );
  zoomOut.value = '100%';
  const canvasBottom = list('ed-canvas-bottom', dim, rendering, zoomControls);
  center.append(
    canvasTop,
    stage,
    canvasBottom,
    list('ed-guides', field('SNS 안전 영역', guideBox), field('중앙 정렬 가이드', alignBox)),
  );
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  status.hidden = true;
  shell.append(shelf, center, props);
  root.append(banner, shell, status);
  container.replaceChildren(root);
  panels();
  updateHistory();
  schedule();
  return {
    getProject: () => copy(p),
    setProject,
    destroy() {
      dead = true;
      abort.abort();
      clearTimeout(statusTimer);
      cancelAnimationFrame(drawFrame);
      root.remove();
    },
  };
}
