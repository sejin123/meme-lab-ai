export function node(tag, cls, txt) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (txt !== undefined) n.textContent = txt;
  return n;
}
const paths = {
  image: 'M3 4h18v16H3z M3 16l5-5 4 4 3-3 6 5 M15 8h.01',
  text: 'M3 6V4h18v2 M12 4v16 M8 20h8',
  style: 'M3 17l5-9 5 9 M5 14h6 M17 3v6 M14 6h6 M18 13v8 M14 17h8',
  layout: 'M3 3h18v18H3z M3 11h18 M12 11v10',
  filter: 'M4 5h16l-6 8v6l-4 2v-8z',
  bubble: 'M3 4h18v13H10l-6 4v-4H3z',
  highlight: 'M3 13l6-2 7-7 4 4-7 7-2 6-3-5z',
  sticker: 'M3 3h18v11l-7 7H3z M14 21v-7h7 M7 9h.01 M14 9h.01 M7 12q3 4 6 0',
  ai: 'M12 2l2.4 6.6L21 11l-6.6 2.4L12 20l-2.4-6.6L3 11l6.6-2.4z M20 2v4 M18 4h4',
  undo: 'M9 4L3 10l6 5 M4 10h10c6 0 8 5 6 10',
  redo: 'M15 4l6 6-6 5 M20 10H10c-6 0-8 5-6 10',
  save: 'M3 3h14l4 4v14H3z M7 3v6h9V3 M7 21v-7h10v7',
  download: 'M12 3v12 M7 11l5 5 5-5 M3 16v5h18v-5',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  settings: 'M3 6h18 M3 12h18 M3 18h18 M7 3v6 M16 9v6 M9 15v6',
  layers: 'M2 8l10-5 10 5-10 5z M3 12l9 5 9-5 M3 16l9 5 9-5',
  add: 'M12 4v16 M4 12h16',
  copy: 'M8 8h13v13H8z M16 8V3H3v13h5',
  up: 'M12 20V4 M6 10l6-6 6 6',
  down: 'M12 4v16 M6 14l6 6 6-6',
  trash: 'M3 6h18 M8 6V3h8v3 M6 6l1 15h10l1-15 M10 10v7 M14 10v7',
  upload: 'M12 16V3 M6 9l6-6 6 6 M3 16v5h18v-5',
  grid: 'M3 3h18v18H3z M3 12h18 M12 3v18',
  more: 'M5 12h.01 M12 12h.01 M19 12h.01',
  back: 'M20 12H4 M10 6l-6 6 6 6',
  close: 'M5 5l14 14 M5 19L19 5',
  minus: 'M4 12h16',
  center: 'M12 2v20 M2 12h20 M6 6h12v12H6z',
};
export function icon(key) {
  const ns = 'http://www.w3.org/2000/svg',
    svg = document.createElementNS(ns, 'svg'),
    p = document.createElementNS(ns, 'path');
  for (const [k, v] of Object.entries({
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '1.8',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  }))
    svg.setAttribute(k, v);
  p.setAttribute('d', paths[key] || paths.add);
  svg.append(p);
  return svg;
}
export function button(label, fn, { ico = '', cls = '', compact = false } = {}) {
  const b = node('button', 'ed-btn ' + cls);
  b.type = 'button';
  if (ico) b.append(icon(ico));
  if (compact) {
    b.title = label;
    b.setAttribute('aria-label', label);
  } else b.append(document.createTextNode(label));
  b.onclick = fn;
  return b;
}
export function field(label, control) {
  const wrap = node('label', 'ed-field');
  wrap.append(node('span', '', label), control);
  return wrap;
}
export function select(options, val, cb) {
  const s = node('select');
  Object.entries(options).forEach(([k, v]) => s.add(new Option(v, k)));
  s.value = String(val);
  s.onchange = () => cb(s.value);
  return s;
}
export function popup(title, body) {
  const d = node('dialog', 'ed-modal'),
    head = node('div', 'ed-modal-head');
  head.append(
    node('h2', '', title),
    button('닫기', () => d.close(), { ico: 'close', compact: true }),
  );
  d.append(head, body);
  document.body.append(d);
  d.addEventListener('close', () => d.remove(), { once: true });
  d.showModal();
  return d;
}
