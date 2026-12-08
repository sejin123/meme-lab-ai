import { createProject, renderProject, downloadProject, readImage, loadImage, makeImage, validateImageCredit, STYLES } from './render.js';
import { mountEditor } from './editor.js';
import { composeAIRecommendation } from './recommendation-layout.js';
import { CATEGORIES, CHARACTERS, TEMPLATES } from './catalog.js';
import * as rules from './rules.js';
import {
  saveTemplate,
  deleteTemplate,
  saveDraft,
  loadDraft,
  importProject,
  exportProject,
} from './storage.js';
import { generateMemes, getAIStatus, requestTurnstileToken } from './ai-client.js';
import { renderIllustration } from './illustration.js';
import { showPicks, showTemplates, showWorks } from './library.js';
import {
  $,
  el,
  btn,
  select,
  initIcons,
  openModal,
  decision,
  toast,
  copyText,
  nameDialog,
  setPreference,
  loadPreference,
  imageCreditLine,
} from './ui.js';

const styles = [
  ['공감형', '😌'],
  ['킹받는 스타일', '😤'],
  ['광기', '🤪'],
  ['자조형', '🫠'],
  ['반전형', '🎭'],
  ['감성형', '🌙'],
  ['상황극', '🎬'],
  ['한국 예능', '📺'],
  ['인터넷 커뮤니티', '💬'],
  ['귀여운 스타일', '🐾'],
  ['블랙코미디', '🖤'],
  ['랜덤', '🎲'],
];
const actions = [
  '다른 밈 만들기',
  '더 웃기게',
  '더 킹받게',
  '더 짧게',
  '더 공감되게',
  '더 황당하게',
  '더 귀엽게',
  '더 과장되게',
  '한국 예능 스타일로',
  '인터넷 커뮤니티 스타일로',
  '문구만 다시 생성',
  '스타일만 다시 생성',
  '랜덤 생성',
];
let humor = loadPreference('humor', '공감형'),
  photos = [],
  current = null,
  editor = null,
  recordId = null,
  dirty = false;
let status = { available: false },
  job = null,
  lastRandom = '',
  pageEpoch = 0,
  uploadBusy = false;
let writeQueue = Promise.resolve(),
  draftTimer = 0;
const consentedModes = new Set();
const favorites = new Map();
initIcons();
function message(str = '') {
  $('form-msg').textContent = str;
  $('form-msg').hidden = !str;
  $('search-recovery').hidden = true;
}
function refreshVisualMode() {
  $('visual-mode').disabled = Boolean(job) || uploadBusy || photos.length > 0;
  const note = photos.length ? '등록한 사진을 우선 사용합니다.' :
    $('visual-search').checked ? '위키미디어 공용에서 이용 조건을 확인한 사진을 찾습니다.' : '';
  $('visual-mode-note').textContent = note;
  $('visual-mode-note').hidden = !note;
}
function count() {
  $('count').textContent = $('prompt').value.length.toLocaleString() + ' / 1,000';
}
function refreshMode() {
  const online = status.available && $('source').value === 'auto';
  $('mode-label').textContent = online ? 'Gemini 연결됨' : '기기 내 규칙 추천';
  $('mode-label').classList.toggle('online', online);
}
function chooseStyle(name) {
  humor = name;
  setPreference('humor', name);
  paintStyles();
}
function styleButton(pair, modal = false) {
  const [name, emoji] = pair,
    short = name === '킹받는 스타일' ? '킹받는' : name;
  const b = btn(
    emoji + ' ' + short,
    () => {
      chooseStyle(name);
      if (modal) $('modal').close();
    },
    'chip' + (humor === name ? ' active' : ''),
  );
  b.setAttribute('aria-pressed', String(humor === name));
  return b;
}
function paintStyles() {
  const visible = styles.slice(0, 5);
  const selected = styles.find(([name]) => name === humor);
  if (selected && !visible.includes(selected)) visible[4] = selected;
  const more = btn(
    '더보기',
    () => {
      const options = el('div', 'style-options');
      options.append(...styles.map((s) => styleButton(s, true)));
      openModal('유머 스타일 선택', options);
    },
    'chip chip-more',
    'down',
  );
  $('humor').replaceChildren(...visible.map((s) => styleButton(s)), more);
}
function paintPhotos() {
  $('photos').replaceChildren(
    ...photos.map(({ src }, i) => {
      const b = btn(
        '',
        () => {
          photos.splice(i, 1);
          paintPhotos();
        },
        '',
      );
      b.setAttribute('aria-label', i + 1 + '번째 사진 삭제');
      const img = el('img');
      img.src = src;
      img.alt = '';
      b.append(img, el('span', null, '×'));
      return b;
    }),
  );
  refreshVisualMode();
}
async function addPhotos(files) {
  if (uploadBusy) return;
  uploadBusy = true;
  refreshVisualMode();
  $('generate').disabled = true;
  $('random').disabled = true;
  message('사진의 형식과 크기를 확인하고 있습니다.');
  try {
    if (files.length + photos.length > 12) throw Error('한 작업에 사진을 최대 12장까지 등록할 수 있습니다.');
    const added = [];
    for (const f of files) added.push({ src: await readImage(f) });
    photos.push(...added);
    paintPhotos();
    message();
  } catch (e) {
    message(e.message);
  } finally {
    $('photo').value = '';
    uploadBusy = false;
    refreshVisualMode();
    $('generate').disabled = Boolean(job);
    $('random').disabled = Boolean(job);
  }
}
function queueDraft(p) {
  const snap = structuredClone(p);
  writeQueue = writeQueue.catch(() => {}).then(() => saveDraft(snap));
  writeQueue.catch((e) => toast(e.message || '임시저장에 실패했습니다. JSON으로 백업할 수 있습니다.'));
  return writeQueue;
}
function changed(p) {
  dirty = true;
  current = p;
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => {
    draftTimer = 0;
    queueDraft(current);
  }, 220);
}
function flush() {
  if (draftTimer && current) {
    clearTimeout(draftTimer);
    draftTimer = 0;
    queueDraft(current);
  }
  return writeQueue;
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) flush();
});
async function openProject(p, id = null) {
  if (!current) {
    try {
      const draft = await loadDraft();
      if (draft) {
        current = draft;
        dirty = true;
      }
    } catch (e) {
      toast(e.message);
    }
  }
  if (current && dirty && p.id !== current.id) {
    const ok = await decision(
      '편집할 작업 변경',
      '현재 임시 작업을 선택한 밈으로 바꿀까요? 내 작업에 저장한 템플릿은 계속 이용할 수 있습니다.',
      [
        [false, '현재 작업 유지'],
        [true, '선택한 밈 열기', 'primary'],
      ],
    );
    if (!ok) return;
  }
  await flush().catch(() => {});
  current = structuredClone(p);
  dirty = false;
  recordId = id;
  editor?.destroy();
  editor = null;
  queueDraft(current);
  if (location.hash === '#editor') await route();
  else location.hash = 'editor';
}
function projectFrom(m, input = [], mode = 'manual', { isPhoto = input.length > 0, background, imageRatio, imageCredits = [] } = {}) {
  const p = createProject({ ...m, image: input[0], generationMode: mode });
  if (input.length > 1) p.images.push(...input.slice(1).map(makeImage));
  p.images.forEach((image, i) => {
    if (imageCredits[i]) image.credit = validateImageCredit(imageCredits[i]);
  });
  if (!input.length) p.background = CHARACTERS.find((c) => c.id === m.baseImageId)?.color || p.background;
  if (m.background && /^#[0-9a-f]{6}$/i.test(m.background)) p.background = m.background;
  if (typeof background === 'string' && /^#[0-9a-f]{6}$/i.test(background)) p.background = background;
  if (Array.isArray(m.recommendationTags)) p.recommendationTags = m.recommendationTags.slice(0, 24);
  return mode === 'ai' || (!isPhoto && background)
    ? composeAIRecommendation(p, m, { isPhoto, imageRatio })
    : p;
}
async function saveEdited(p) {
  const value = await nameDialog(p.title, Boolean(recordId));
  if (!value) return;
  const id = !value.newCopy ? recordId : null;
  const named = { ...p, name: value.name, title: value.name, updatedAt: new Date().toISOString() };
  const rec = await saveTemplate(named, { id: id || undefined, name: value.name });
  recordId = rec.id;
  current = named;
  editor?.setProject(named);
  dirty = false;
  queueDraft(named);
  toast('내 작업에 저장했습니다.');
}
async function pickJSON() {
  const f = await new Promise((resolve) => {
    const field = el('input');
    field.type = 'file';
    field.accept = '.json,application/json';
    field.onchange = () => resolve(field.files?.[0]);
    field.oncancel = () => resolve(null);
    field.click();
  });
  if (!f) return null;
  const p = await importProject(f);
  if (
    current &&
    dirty &&
    !(await decision('JSON 작업 불러오기', '확인한 백업 파일로 현재 편집 작업을 바꿀까요?', [
      [false, '취소'],
      [true, '불러오기', 'primary'],
    ]))
  )
    return null;
  dirty = false;
  recordId = null;
  return p;
}
async function route() {
  const token = ++pageEpoch,
    which = location.hash.slice(1),
    page = ['templates', 'works', 'editor'].includes(which) ? which : 'home';
  if (editor && page !== 'editor') {
    current = editor.getProject();
    flush();
    editor.destroy();
    editor = null;
  }
  $('home').hidden = page !== 'home';
  $('library-view').hidden = !['templates', 'works'].includes(page);
  $('editor-view').hidden = page !== 'editor';
  document.querySelectorAll('[data-nav]').forEach((a) => {
    const yes = a.dataset.nav === page;
    a.classList.toggle('active', yes);
    if (yes) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  window.scrollTo(0, 0);
  try {
    if (page === 'templates') showTemplates((m) => openProject(projectFrom(m)));
    if (page === 'works')
      await showWorks({
        open: openProject,
        refresh: route,
        onDelete: (id) => {
          if (id === recordId) recordId = null;
          for (const [k, v] of favorites) if (v === id) favorites.delete(k);
        },
        importFile: async () => {
          const p = await pickJSON();
          if (p) await openProject(p);
        },
      });
    if (page === 'editor' && !editor) {
      if (!current) {
        let draft;
        try {
          draft = await loadDraft();
        } catch (e) {
          toast(e.message);
        }
        if (token !== pageEpoch) return;
        current = draft || createProject();
        dirty = Boolean(draft);
      }
      editor = mountEditor($('editor-view'), current, {
        onChange: changed,
        onSave: saveEdited,
        onBack: () => (location.hash = 'home'),
        onAI: (p, purpose) => {
          if (purpose === 'caption') return recommendPost(p);
          current = p;
          const text = p.elements
            .filter((l) => l.type === 'text')
            .map((l) => l.text)
            .join(' / ');
          $('prompt').value = (text || p.title).slice(0, 1000);
          photos = p.images.filter((im) => im.src.startsWith('data:image/')).map(({ src, credit }) => ({ src, credit }));
          $('ratio').value = p.aspectRatio;
          paintPhotos();
          count();
          location.hash = 'home';
          requestAnimationFrame(() => $('studio').scrollIntoView());
        },
        onExportJSON: exportProject,
        onImportJSON: pickJSON,
      });
    }
  } catch (e) {
    toast(e.message);
  }
}
function getInputs() {
  return {
    text: $('prompt').value.trim(),
    humor,
    style: humor,
    category: $('category').value,
    intensity: Number($('intensity').value),
    aspectRatio: $('ratio').value,
    visualMode: !photos.length && $('visual-search').checked ? 'search' : 'draw',
    images: photos.map((im) => im.src),
    imageCredits: photos.map((im) => im.credit),
  };
}
function busy(on) {
  refreshVisualMode();
  $('generate').disabled = on;
  $('random').disabled = on;
  $('cancel-generate').hidden = !on;
  $('generate').querySelector('span').textContent = on ? '시안 만드는 중…' : '밈 시안 생성하기';
  $('results')
    .querySelectorAll('.regenerate button')
    .forEach((b) => (b.disabled = on));
}
async function consent(visualMode = 'draw') {
  if (consentedModes.has(visualMode)) return true;
  const search = visualMode === 'search';
  const agree = await decision(
    search ? '인터넷에서 사진을 찾을까요?' : 'Gemini로 밈을 만들까요?',
    (search
      ? '입력한 문구를 Cloudflare Workers를 거쳐 Google Gemini에 보내 자막과 검색어를 만듭니다. 검색어는 위키미디어 공용(Wikimedia Commons) 검색 API로 보냅니다. '
      : '문구와 첫 번째 사진의 축소본을 Cloudflare Workers를 거쳐 Google Gemini로 보냅니다. 사진 없이 새 그림을 만들 때는 Gemini가 작성한 장면 설명을 Cloudflare의 이미지 생성 모델에도 보낼 수 있습니다. ') +
    '무료 Gemini 서비스의 입력과 결과는 제품 개선과 사람의 검토에 사용될 수 있으므로 개인정보나 민감한 사진은 제외해 주세요.',
    [
      [false, search ? '검색 취소' : '기기에서만 추천'],
      [true, search ? '동의하고 검색' : '동의하고 생성', 'primary'],
    ],
  );
  if (agree) consentedModes.add(visualMode);
  return agree;
}
async function recommendPost(project) {
  if (job) return;
  const controller = new AbortController();
  job = controller;
  const signal = controller.signal;
  const input = {
    ...getInputs(),
    text:
      project.elements
        .filter((l) => l.type === 'text')
        .map((l) => l.text)
        .join(' / ')
        .slice(0, 1000) || project.title,
    images: project.images.map((im) => im.src).filter((s) => s.startsWith('data:image/')),
    aspectRatio: project.aspectRatio,
  };
  let d,
    mode = '규칙 기반 추천',
    reason = '',
    batch;
  try {
    status = await getAIStatus({ signal });
    refreshMode();
    if (status.available && $('source').value === 'auto') {
      const permitted = await consent();
      if (permitted === null) return;
      if (permitted) {
        const host = el('div'),
          cancel = btn('요청 취소', () => $('modal').close());
        d = openModal('게시글과 해시태그 생성 중', host, cancel);
        const abort = () => controller.abort();
        d.addEventListener('close', abort, { once: true });
        try {
          const token = await requestTurnstileToken(host, status.turnstileSiteKey, { signal });
          batch = await generateMemes(
            { ...input, visualMode: 'draw', image: input.images[0], includeIllustration: false, consent: true, turnstileToken: token },
            { signal },
          );
          mode = 'Gemini 추천';
        } catch (e) {
          if (signal.aborted) throw e;
          reason = e.message;
        } finally {
          d.removeEventListener('close', abort);
          if (d.open) d.close();
        }
      }
    }
    batch ??= rules.recommendOffline(input);
    const box = el('div', 'post-options');
    if (reason) box.append(el('p', 'result-note', reason));
    for (const m of batch.memes) {
      const row = el('div', 'post-option');
      row.append(
        el('p', null, m.caption),
        el('small', null, m.hashtags.map((t) => '#' + t).join(' ')),
        btn(
          '이 문구 적용',
          () => {
            if (editor && editor.getProject().id === project.id) {
              const next = editor.getProject();
              next.caption = m.caption;
              next.hashtags = m.hashtags;
              editor.setProject(next);
              toast('게시글과 해시태그를 적용했습니다.');
            }
            $('modal').close();
          },
          'result-control',
        ),
      );
      box.append(row);
    }
    openModal('SNS 게시글 · ' + mode, box);
  } catch (e) {
    toast(signal.aborted ? '요청을 취소했습니다.' : e.message);
  } finally {
    job = null;
  }
}
async function sceneFromResult(result, searching) {
  const src = result.sceneImage;
  const background = searching ? undefined : result.illustration?.background;
  let credit;
  if (searching) {
    try { credit = validateImageCredit(result.imageCredit); }
    catch { throw Error('사진의 출처와 이용 조건을 확인할 수 없습니다. 다시 검색해 주세요.'); }
  }
  if (typeof src === 'string' && src.length <= 4 * Math.ceil((4 * 1024 * 1024) / 3) + 32 &&
      /^data:image\/(?:jpeg|png);base64,/.test(src)) {
    try {
      const image = await loadImage(src);
      if (Math.max(image.naturalWidth, image.naturalHeight) <= 4096 && image.naturalWidth * image.naturalHeight <= 8_000_000) {
        return { image: src, imageRatio: image.naturalWidth / image.naturalHeight, background, kind: searching ? 'search' : 'raster', credit };
      }
    } catch {
      // A damaged optional raster must not discard the captions or the validated illustration.
    }
  }
  if (searching) throw Error('검색한 사진을 열 수 없습니다. 다시 검색해 주세요.');
  if (!result.illustration) throw new Error('상황에 맞는 그림을 받지 못했습니다.');
  return { image: renderIllustration(result.illustration), background, imageRatio: 4 / 3, kind: 'illustration' };
}
function searchFailure(reason, opts) {
  if (!opts.scene) $('results').hidden = true;
  message(reason || '인터넷 사진 검색에 연결하지 못했습니다.');
  $('search-recovery').hidden = false;
  $('retry-search').onclick = () => {
    $('source').value = 'auto';
    refreshMode();
    generate(opts);
  };
  $('form-msg').scrollIntoView({ block: 'nearest' });
}
async function generate(opts = {}) {
  if (job || uploadBusy) return;
  const input = opts.input || getInputs(),
    instruction = opts.instruction || '',
    previous = opts.previous || null,
    searching = !input.images.length && input.visualMode === 'search';
  if (!input.text && !input.images.length) {
    message('사진을 올리거나 상황을 한 줄 입력해 주세요.');
    $('prompt').focus();
    return;
  }
  const controller = new AbortController();
  job = controller;
  busy(true);
  message();
  let mode = 'rules',
    reason = '',
    scene = opts.scene,
    batch;
  try {
    if (!opts.local && $('source').value === 'auto') {
      if (!status.available) status = await getAIStatus({ signal: controller.signal });
      refreshMode();
      if (status.available) {
        const agree = await consent(searching ? 'search' : 'draw');
        controller.signal.throwIfAborted();
        if (agree === null && !searching) return;
        if (agree) {
          const verify = el('div');
          $('form-msg').before(verify);
          try {
            const token = await requestTurnstileToken(verify, status.turnstileSiteKey, {
              signal: controller.signal,
            });
            const newScene = !input.images.length &&
              (!scene || instruction === '다른 밈 만들기' || instruction === '랜덤 생성');
            const result = await generateMemes(
              {
                ...input,
                image: input.images[0] || null,
                instruction,
                previous,
                includeIllustration: newScene,
                useImageModel: newScene && !searching,
                consent: true,
                turnstileToken: token,
              },
              { signal: controller.signal },
            );
            if (newScene) scene = await sceneFromResult(result, searching);
            batch = result;
            mode = 'ai';
          } catch (e) {
            if (controller.signal.aborted) throw e;
            reason = e.message;
          } finally {
            verify.remove();
          }
        } else reason = searching ? '사진 검색을 취소했습니다.' : '외부 전송 없이 이 기기에서 추천했습니다.';
      } else reason = searching ? '사진 검색 서비스에 연결할 수 없습니다. 잠시 후 다시 검색해 주세요.' : status.message;
    }
    if (!batch) {
      if (searching) {
        searchFailure(reason || '사진 검색에는 온라인 연결이 필요합니다. 다시 검색하거나 그림 그리기를 선택해 주세요.', opts);
        return;
      }
      const stats =
        input.images.length && rules.analyzeImage ? await rules.analyzeImage(input.images[0]) : null;
      batch = await rules.recommendOffline({ ...input, imageStats: stats, action: instruction, previous });
    }
    controller.signal.throwIfAborted();
    const next = batch.memes.map((m) => ({
      m,
      p: scene
        ? projectFrom(m, [scene.image], mode, { isPhoto: false, background: scene.background, imageRatio: scene.imageRatio, imageCredits: [scene.credit] })
        : projectFrom(m, input.images, mode, { imageCredits: input.imageCredits }),
    }));
    await showResults(next, mode, reason, input, scene, controller.signal);
    controller.signal.throwIfAborted();
    $('results').scrollIntoView({
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      block: 'start',
    });
  } catch (e) {
    if (controller.signal.aborted) message('생성을 취소했습니다.');
    else if (searching) searchFailure(e.message, opts);
    else message(e.message);
  } finally {
    if (job === controller) {
      job = null;
      busy(false);
    }
  }
}
async function favorite(item, b) {
  if (b.disabled) return;
  b.disabled = true;
  try {
    if (favorites.has(item.p.id)) {
      await deleteTemplate(favorites.get(item.p.id));
      favorites.delete(item.p.id);
      b.setAttribute('aria-pressed', 'false');
      toast('즐겨찾기를 해제했습니다.');
    } else {
      const p = structuredClone(item.p);
      p.recommendationTags = [...new Set([...p.recommendationTags, '즐겨찾기'])];
      const rec = await saveTemplate(p, { name: p.title });
      favorites.set(p.id, rec.id);
      b.setAttribute('aria-pressed', 'true');
      toast('내 작업의 즐겨찾기에 담았습니다.');
    }
  } finally {
    b.disabled = false;
  }
}
async function showResults(items, mode, reason, input, scene, signal) {
  const header = el('header', 'section-head'),
    group = el('div', 'section-title');
  group.append(el('h2', null, '추천 밈 시안 5개'));
  header.append(
    group,
    el(
      'span',
      'mode-label' + (mode === 'ai' ? ' online' : ''),
      mode === 'ai' ? 'Gemini 생성' : '규칙 기반 추천',
    ),
  );
  const grid = el('div', 'results-grid');
  for (const item of items) {
    signal.throwIfAborted();
    const { m, p } = item,
      card = el('article', 'result-card'),
      wrap = el('div', 'canvas-wrap'),
      canvas = el('canvas');
    canvas.role = 'img';
    wrap.style.aspectRatio = p.canvasWidth + ' / ' + p.canvasHeight;
    canvas.setAttribute('aria-label', [m.title, m.topText, m.bottomText].filter(Boolean).join(' · '));
    wrap.append(canvas);
    const body = el('div', 'card-body'),
      tools = el('div', 'card-actions');
    body.append(
      el('span', 'meta', STYLES[m.style] || '클래식'),
      el('h3', null, m.title),
      el('p', null, m.reason),
    );
    const fav = btn('즐겨찾기', (b) => favorite(item, b), 'result-control', 'heart');
    fav.setAttribute('aria-pressed', 'false');
    tools.append(
      btn('편집하기', () => openProject(p), 'result-control primary', 'edit'),
      btn('PNG', () => downloadProject(p, { format: 'png' }), 'result-control', 'download'),
      btn(
        '문구 복사',
        () => copyText([m.topText, m.bottomText].filter(Boolean).join('\n')),
        'result-control',
        'copy',
      ),
      fav,
    );
    body.append(tools);
    card.append(wrap, body);
    grid.append(card);
    await renderProject(canvas, p);
  }
  const regen = el('div', 'regenerate'),
    target = select(
      items.map(({ m }, i) => [String(i), m.title]),
      '바꿀 시안',
    ),
    action = select(
      actions.map((a) => [a, a]),
      '재생성 방식',
    );
  regen.append(
    el('strong', null, '다시 만들기'),
    target,
    action,
    btn(
      '재생성',
      () =>
        generate({
          input,
          previous: items[+target.value].m,
          scene,
          instruction: action.value,
        }),
      'btn',
      'refresh',
    ),
  );
  const sceneNotes = {
    search: '위키미디어 공용에서 찾은 사진에 다섯 가지 자막을 붙였습니다.',
    raster: 'Cloudflare 이미지 모델로 만든 장면에 다섯 가지 자막을 붙였습니다.',
    illustration: 'Gemini가 구성한 간단한 일러스트에 다섯 가지 자막을 붙였습니다.',
  };
  const credits = items[0].p.images.map((im) => im.credit).filter(Boolean);
  const imageNote = scene ? sceneNotes[scene.kind] :
    credits.length ? '선택한 사진에 자막을 붙였습니다.' :
    input.images.length ? '올린 사진에 자막을 붙였습니다.' : '기기에 저장된 기본 일러스트를 사용했습니다.';
  const note = el('p', 'result-note', [reason, imageNote].filter(Boolean).join(' '));
  signal.throwIfAborted();
  $('results').replaceChildren(header, note, ...credits.map(imageCreditLine), grid, regen);
  $('results').hidden = false;
}
function randomMeme() {
  const choices = TEMPLATES.filter(
    (t) => t.id !== lastRandom && ($('category').value === '자동 선택' || t.category === $('category').value),
  );
  const m = choices[Math.floor(Math.random() * choices.length)] || TEMPLATES[0];
  lastRandom = m.id;
  $('prompt').value = m.topText;
  count();
  const input = { ...getInputs(), category: m.category };
  return generate({ local: input.visualMode !== 'search', input, instruction: '랜덤 생성' });
}
function info() {
  const list = el('ol', 'info-list');
  for (const text of [
    '상황을 적고 AI로 그림을 그리거나 인터넷에서 사진을 찾는 방법을 선택하세요. 직접 올린 사진이 있으면 그 사진을 사용합니다.',
    '생성 버튼을 누르면 시안 5개가 나옵니다. AI가 연결되어 있으면 외부 전송 여부를 먼저 선택합니다.',
    '시안을 편집기로 열어 자막을 끌어 옮기고 필터나 스티커를 추가하세요.',
    '화면 비율을 선택해 PNG·JPEG로 다운로드하세요. 내 작업에 저장하거나 JSON으로 백업할 수 있습니다.',
  ])
    list.append(el('li', null, text));
  openModal('사용 방법', list);
}
function privacy() {
  const list = el('ul', 'info-list');
  for (const text of [
    '이미지 편집과 규칙 기반 추천은 브라우저 안에서 처리합니다. 임시 작업과 템플릿은 이 기기의 IndexedDB에 보관합니다.',
    '동의 후 AI 생성을 실행하면 문구와 위치 메타데이터를 제거한 첫 번째 사진의 축소본이 Cloudflare Workers를 거쳐 Google Gemini로 전송됩니다.',
    '그림 그리기를 선택하면 Gemini가 작성한 장면 설명을 Cloudflare 이미지 생성 모델에 보낼 수 있습니다. 해당 모델을 이용할 수 없으면 Gemini의 일러스트를 표시합니다.',
    '인터넷 사진 찾기를 선택하면 Gemini가 작성한 검색어를 위키미디어 공용 검색 API로 보냅니다. 검색한 사진의 출처와 이용 조건을 결과와 편집 작업에 표시합니다.',
    '무료 Gemini 서비스는 입력과 출력을 서비스 개선에 이용할 수 있으며 사람이 검토할 수 있습니다. 민감한 정보는 제외해 주세요.',
    '직접 만든 기본 일러스트와 SIL OFL 글꼴을 사용합니다. 업로드하는 사진의 이용 권한을 확인해 주세요.',
  ])
    list.append(el('li', null, text));
  const a = el('a', null, 'Google Gemini API 이용 약관');
  a.href = 'https://ai.google.dev/gemini-api/terms';
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  const li = el('li');
  li.append(a);
  list.append(li);
  openModal('개인정보 및 리소스 안내', list);
}
$('prompt').oninput = () => {
  count();
  message();
};
$('photo').onchange = (e) => addPhotos([...e.target.files]);
$('visual-mode').onchange = () => {
  refreshVisualMode();
  message();
};
$('switch-draw').onclick = () => {
  $('visual-draw').checked = true;
  refreshVisualMode();
  message('그림 그리기로 전환했습니다. 밈 시안 생성하기를 눌러 주세요.');
  $('generate').focus();
};
for (const type of ['dragover', 'dragleave', 'drop'])
  $('dropzone').addEventListener(type, (e) => {
    e.preventDefault();
    $('dropzone').classList.toggle('drag', type === 'dragover');
    if (type === 'drop') addPhotos([...e.dataTransfer.files]);
  });
$('advanced-btn').onclick = () => {
  const show = $('advanced').hidden;
  $('advanced').hidden = !show;
  $('advanced-btn').setAttribute('aria-expanded', String(show));
};
for (const c of [{ id: '자동 선택', label: '자동 선택' }, ...CATEGORIES]) {
  const o = el('option', null, c.label);
  o.value = c.id;
  $('category').append(o);
}
$('source').value = loadPreference('source', 'auto');
$('source').onchange = () => {
  setPreference('source', $('source').value);
  refreshMode();
};
$('create-form').onsubmit = (e) => {
  e.preventDefault();
  generate();
};
$('random').onclick = randomMeme;
$('cancel-generate').onclick = () => {
  job?.abort();
  if ($('modal').open) $('modal').close();
};
$('help').onclick = info;
$('privacy').onclick = privacy;
$('close-modal').onclick = () => $('modal').close();
$('modal').onclick = (e) => {
  if (e.target === $('modal') && e.clientX !== 0) {
    const r = $('modal').getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      $('modal').close();
  }
};
window.addEventListener('hashchange', route);
paintStyles();
refreshVisualMode();
showPicks((m) => openProject(projectFrom(m)));
route();
getAIStatus().then((s) => {
  status = s;
  refreshMode();
});
if ('serviceWorker' in navigator)
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
