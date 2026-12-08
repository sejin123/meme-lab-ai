export function imageCreditLine(credit) {
  const line = document.createElement('p');
  line.className = 'image-credit';
  const link = (label, url) => {
    const a = document.createElement('a');
    a.textContent = label;
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    return a;
  };
  line.append('이미지 출처 · ', link(credit.title, credit.sourceUrl));
  if (credit.author) line.append(' · ' + credit.author);
  line.append(' · ', link(credit.license === 'Public domain' ? '퍼블릭 도메인' : 'CC0', credit.licenseUrl));
  return line;
}

const drawings = {
  book: '<path d="M3 5c4-1 6 0 9 2 3-2 6-3 9-2v14c-4-1-6 0-9 2-3-2-6-3-9-2zM12 7v14"/>',
  wand: '<path d="m3 21 11-11 3 3L6 24z" transform="translate(0 -2)"/><path d="m12 11 3 3M6 2l1.2 3.8L11 7 7.2 8.2 6 12 4.8 8.2 1 7l3.8-1.2zM17 2v4m-2-2h4m1 11v5m-2.5-2.5h5"/>',
  spark: '<path d="m11 2 2.1 6.9L20 11l-6.9 2.1L11 20l-2.1-6.9L2 11l6.9-2.1zM20 2v4m-2-2h4"/>',
  dice: '<rect x="3" y="3" width="18" height="18" rx="4" transform="rotate(-9 12 12)"/><g fill="currentColor" stroke="none"><circle cx="7.7" cy="8.8" r="1.4"/><circle cx="15.7" cy="7.5" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="8.5" cy="16.5" r="1.4"/><circle cx="16.5" cy="15.2" r="1.4"/></g>',
  sliders:
    '<path d="M3 6h5m4 0h9M3 12h10m4 0h4M3 18h3m4 0h11"/><g fill="white"><circle cx="10" cy="6" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="8" cy="18" r="2"/></g>',
  down: '<path d="m5 9 7 7 7-7"/>',
  close: '<path d="m5 5 14 14M19 5 5 19"/>',
  layers: '<path d="m2 8 10-6 10 6-10 6z"/><path d="m3 12 9 5 9-5m-18 4 9 5 9-5" fill="none"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  heart: '<path d="M12 21s-9-6-9-12c0-5 6-7 9-2 3-5 9-3 9 2 0 6-9 12-9 12z"/>',
  download: '<path d="M12 2v13m-5-5 5 5 5-5M3 15v5h18v-5"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>',
  refresh: '<path d="M20 9a8 8 0 1 0 0 7m0-13v6h-6"/>',
  edit: '<path d="m3 16 12-12 5 5L8 21l-6 1zM12 7l5 5"/>',
  folder: '<path d="M2 6h8l2 3h10v12H2z"/>',
};
export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [key, value] of Object.entries({
    viewBox: '0 0 24 24',
    class: 'ic',
    fill: 'none',
    'stroke-width': '1.8',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  }))
    svg.setAttribute(key, value);
  svg.innerHTML = drawings[name] || '';
  return svg;
}
export function initIcons() {
  for (const i of document.querySelectorAll('[data-icon]')) {
    const svg = icon(i.dataset.icon);
    i.classList.forEach((c) => svg.classList.add(c));
    i.replaceWith(svg);
  }
}
export const $ = (id) => document.getElementById(id);
export function el(tag, cls, txt) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (txt != null) n.textContent = txt;
  return n;
}
export function btn(label, fn, cls = 'btn', glyph) {
  const b = el('button', cls);
  b.type = 'button';
  if (glyph) b.append(icon(glyph));
  b.append(document.createTextNode(label));
  b.onclick = async () => {
    try {
      await fn(b);
    } catch (err) {
      toast(err.message || '작업을 완료할 수 없습니다.');
    }
  };
  return b;
}
export function select(items, label) {
  const s = el('select');
  s.setAttribute('aria-label', label);
  for (const [value, name] of items) {
    const o = el('option', null, name);
    o.value = value;
    s.append(o);
  }
  return s;
}
let snackTimer;
export function toast(msg) {
  clearTimeout(snackTimer);
  $('snack').textContent = msg;
  $('snack').hidden = false;
  snackTimer = setTimeout(() => ($('snack').hidden = true), 4100);
}
export function openModal(title, ...children) {
  const d = $('modal');
  $('modal-title').textContent = title;
  $('modal-body').replaceChildren(...children);
  if (!d.open) d.showModal();
  return d;
}
export function decision(title, message, choices) {
  return new Promise((resolve) => {
    const actions = el('div', 'modal-actions');
    const d = openModal(title, el('p', 'modal-copy', message), actions);
    let answer = null;
    for (const [value, name, style] of choices)
      actions.append(
        btn(
          name,
          () => {
            answer = value;
            d.close();
          },
          'btn ' + (style || ''),
        ),
      );
    d.addEventListener('close', () => resolve(answer), { once: true });
  });
}
export async function copyText(txt) {
  try {
    await navigator.clipboard.writeText(txt);
    toast('클립보드에 복사했습니다.');
  } catch {
    const area = el('textarea');
    area.value = txt;
    area.rows = 5;
    area.style.width = '100%';
    openModal('복사할 문구', area);
    area.select();
  }
}
export function nameDialog(initial, overwrite = false) {
  return new Promise((resolve) => {
    const label = el('label', 'modal-field', '템플릿 이름');
    const input = el('input');
    input.value = initial;
    input.maxLength = 120;
    input.required = true;
    label.append(input);
    const f = el('form');
    const actions = el('div', 'modal-actions');
    const save = el('button', 'btn primary', overwrite ? '변경 내용 저장' : '저장');
    save.type = 'submit';
    const cancel = btn('취소', () => $('modal').close());
    actions.append(cancel);
    let value = null;
    if (overwrite)
      actions.append(
        btn('새 사본 저장', () => {
          if (!input.value.trim()) {
            input.focus();
            return;
          }
          value = { name: input.value.trim(), newCopy: true };
          $('modal').close();
        }),
      );
    actions.append(save);
    f.append(label, actions);
    const d = openModal(overwrite ? '저장된 템플릿 수정' : '내 작업에 저장', f);
    f.onsubmit = (e) => {
      e.preventDefault();
      if (!input.value.trim()) {
        input.focus();
        return;
      }
      value = { name: input.value.trim(), newCopy: false };
      d.close();
    };
    d.addEventListener('close', () => resolve(value), { once: true });
    input.focus();
    input.select();
  });
}
export const loadPreference = (key, defaultValue) => {
  try {
    return localStorage.getItem('meme-lab:' + key) ?? defaultValue;
  } catch {
    return defaultValue;
  }
};
export const setPreference = (key, value) => {
  try {
    localStorage.setItem('meme-lab:' + key, value);
  } catch {
    /* 편집은 저장소 접근 없이도 진행한다. */
  }
};
