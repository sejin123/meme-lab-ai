import { CATEGORIES, CHARACTERS, TEMPLATES } from './catalog.js';
import { STYLES, renderProject } from './render.js';
import { listTemplates, deleteTemplate, saveTemplate, exportProject } from './storage.js';
import { $, el, btn, icon, decision, nameDialog, toast } from './ui.js';

export const categoryName = (id) => CATEGORIES.find((c) => c.id === id)?.label || '일상';
const galleryColors = ['#c5b3ec', '#ffc681', '#afd7eb', '#a9d3ab', '#efa6b9', '#ffe38c'];
export function galleryCard(m, index, open) {
  const card = btn('', () => open(m), 'template-card');
  const art = el('div', 'template-art');
  art.style.setProperty('--card-color', galleryColors[index % galleryColors.length]);
  const animal = CHARACTERS.find((c) => c.id === m.baseImageId) || CHARACTERS[0];
  const image = el('img');
  image.src = animal.src;
  image.alt = '';
  image.loading = 'lazy';
  const label = el('span', 'mini-tag', categoryName(m.category));
  const caption = el('span', 'art-word', m.bottomText);
  art.append(image, label, caption);
  const info = el('div', 'template-info');
  info.append(el('strong', null, m.title), el('small', null, STYLES[m.style] + ' · ' + m.aspectRatio));
  card.append(art, info);
  return card;
}
export function showPicks(open) {
  const featured = ['student-02', 'work-01', 'daily-03', 'pets-02'].map((id) =>
    TEMPLATES.find((m) => m.id === id),
  );
  function paint(style = '') {
    const unique = new Set();
    const picks = style
      ? TEMPLATES.filter((m) => {
          if (m.style !== style || unique.has(m.baseImageId)) return false;
          unique.add(m.baseImageId);
          return true;
        }).slice(0, 4)
      : featured;
    $('picks').replaceChildren(...picks.filter(Boolean).map((m, i) => galleryCard(m, i, open)));
  }
  const filter = selectStyle();
  filter.onchange = () => paint(filter.value);
  $('picks').closest('section').querySelector('.text-link').before(filter);
  paint();
}
function selectStyle() {
  const s = el('select', 'picks-filter');
  s.setAttribute('aria-label', '인기 밈 스타일');
  s.append(new Option('모든 스타일', ''));
  for (const [id, name] of Object.entries(STYLES)) s.append(new Option(name, id));
  return s;
}
export function showTemplates(open) {
  const view = $('library-view'),
    head = el('div', 'section-head');
  head.append(el('h1', null, '밈 템플릿'));
  const row = el('div', 'category-row'),
    grid = el('div', 'gallery');
  view.replaceChildren(head, row, grid);
  function filter(id) {
    for (const b of row.children) {
      const active = b.dataset.id === id;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    }
    const templates = id === 'all' ? TEMPLATES : TEMPLATES.filter((m) => m.category === id);
    grid.replaceChildren(...templates.map((m, i) => galleryCard(m, i, open)));
  }
  for (const c of [{ id: 'all', label: '전체' }, ...CATEGORIES]) {
    const b = btn(c.label, () => filter(c.id), 'category-chip');
    b.dataset.id = c.id;
    row.append(b);
  }
  filter('all');
}
export async function showWorks({ open, importFile, refresh, onDelete }) {
  const view = $('library-view'),
    head = el('div', 'section-head');
  head.append(el('h1', null, '내 작업'), btn('JSON 가져오기', importFile));
  view.replaceChildren(head);
  const records = await listTemplates();
  if (!head.isConnected) return;
  if (!records.length) {
    const empty = el('div', 'panel empty-state');
    empty.append(
      el('h2', null, '저장된 밈이 아직 없어요'),
      el('p', null, '편집기에서 템플릿을 저장하거나 마음에 드는 시안을 즐겨찾기에 담으세요.'),
      btn('밈 만들기', () => (location.hash = 'home'), 'btn primary', 'wand'),
    );
    view.append(empty);
    return;
  }
  const grid = el('div', 'works-grid');
  view.append(grid);
  for (const rec of records) {
    const p = rec.project,
      card = el('article', 'work-card'),
      wrap = el('div', 'canvas-wrap'),
      c = el('canvas');
    c.setAttribute('aria-label', rec.name + ' 미리보기');
    wrap.append(c);
    const body = el('div', 'card-body');
    const isFav = p.recommendationTags?.includes('즐겨찾기');
    body.append(
      el('span', 'meta', isFav ? '즐겨찾기' : '사용자 템플릿'),
      el('h3', null, rec.name),
      el('p', null, p.aspectRatio + ' · ' + new Date(rec.updatedAt).toLocaleDateString('ko-KR')),
    );
    const actions = el('div', 'card-actions');
    actions.append(
      btn('편집하기', () => open(p, rec.id), 'result-control primary', 'edit'),
      btn(
        '이름 변경',
        async () => {
          const value = await nameDialog(rec.name);
          if (value) {
            await saveTemplate(p, { id: rec.id, name: value.name });
            await refresh();
          }
        },
        'result-control',
      ),
      btn('JSON', () => exportProject(p), 'result-control'),
      btn(
        '삭제',
        async () => {
          if (
            await decision('템플릿 삭제', '「' + rec.name + '」을 이 기기에서 삭제할까요?', [
              [false, '취소'],
              [true, '삭제', 'primary'],
            ])
          ) {
            await deleteTemplate(rec.id);
            onDelete(rec.id);
            await refresh();
            toast('템플릿을 삭제했습니다.');
          }
        },
        'result-control',
      ),
    );
    body.append(actions);
    card.append(wrap, body);
    grid.append(card);
    await renderProject(c, p);
    if (!grid.isConnected) return;
  }
}
