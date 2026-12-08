import { ART_IDS, RATIOS, STICKERS, layoutSlots, clamp } from './project.js';
import { loadImage } from './image-io.js';
export * from './project.js';
export { readImage, loadImage, validateProjectImages, inspectImage } from './image-io.js';

const surface = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
const bgCache = new WeakMap(),
  tickets = new WeakMap();
let composition;
const fonts = {
  sans: 'Pretendard,"Malgun Gothic",sans-serif',
  impact: 'Poster,Pretendard,"Arial Black",sans-serif',
  serif: '"Batang", "AppleMyungjo", serif',
  mono: 'Consolas, "Malgun Gothic", monospace',
  rounded: '"Arial Rounded MT Bold", Pretendard, sans-serif',
};
let loadedFonts;
function ensureFonts() {
  if (!document.fonts) return;
  return (loadedFonts ??= Promise.all([
    document.fonts.load('400 72px Poster', '밈'),
    document.fonts.load('700 72px Pretendard', '밈'),
  ]));
}
const segmenter = globalThis.Intl?.Segmenter ? new Intl.Segmenter('ko', { granularity: 'grapheme' }) : null;
function wrap(ctx, text, width, maxLines = 100) {
  const lines = [];
  for (const part of String(text).split('\n')) {
    let row = '',
      used = 0;
    const chars = segmenter ? Array.from(segmenter.segment(part), (v) => v.segment) : Array.from(part);
    for (const ch of chars) {
      const next = ctx.measureText(ch).width;
      if (row && used + next > width) {
        lines.push(row.trimEnd());
        row = '';
        used = 0;
        if (lines.length >= maxLines) return lines;
      }
      row += ch;
      used += next;
    }
    lines.push(row);
  }
  return lines;
}
function wrapWords(ctx, text, width) {
  const lines = [];
  for (const paragraph of text.split('\n')) {
    let row = '';
    for (const word of paragraph.trim().split(/\s+/)) {
      const candidate = row ? row + ' ' + word : word;
      if (ctx.measureText(candidate).width <= width) {
        row = candidate;
        continue;
      }
      if (row) lines.push(row);
      const pieces = wrap(ctx, word, width);
      row = pieces.pop() || '';
      lines.push(...pieces);
    }
    lines.push(row);
  }
  return lines;
}
function round(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
}
function textBlock(ctx, l, w, h, unit) {
  if (!l.text) return;
  const pad = (l.type === 'bubble' ? 0.105 : 0.025) * w,
    avail = Math.max(1, w - 2 * pad - l.strokeWidth * unit),
    maxH = h * (l.type === 'bubble' ? 0.76 : 0.94);
  function arrange(size) {
    ctx.font = l.weight + ' ' + size + 'px ' + fonts[l.font];
    if ('letterSpacing' in ctx) ctx.letterSpacing = l.spacing * unit + 'px';
    const lines = l.lineBreak === 'words' ? wrapWords(ctx, l.text, avail) : wrap(ctx, l.text, avail);
    return { size, lines, dh: size * l.lineHeight };
  }
  let lo = 1,
    hi = Math.max(1, l.size * unit),
    best = arrange(lo),
    trial = arrange(hi);
  if (trial.dh * trial.lines.length <= maxH) best = trial;
  else {
    for (let j = 0; j < 9; j++) {
      let mid = (lo + hi) / 2;
      trial = arrange(mid);
      if (trial.dh * trial.lines.length <= maxH) {
        lo = mid;
        best = trial;
      } else hi = mid;
    }
  }
  ctx.font = l.weight + ' ' + best.size + 'px ' + fonts[l.font];
  if (l.bg && l.type === 'text') {
    ctx.fillStyle = l.bg;
    round(ctx, -w / 2, (-best.dh * best.lines.length) / 2, w, best.dh * best.lines.length, 5 * unit);
    ctx.fill();
  }
  const tx = l.align === 'left' ? -w / 2 + pad : l.align === 'right' ? w / 2 - pad : 0;
  ctx.textAlign = l.align;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.fillStyle = l.color;
  ctx.strokeStyle = l.stroke;
  ctx.lineWidth = l.strokeWidth * unit;
  if (l.shadow) {
    ctx.shadowColor = '#1d1926';
    ctx.shadowOffsetX = 3 * unit;
    ctx.shadowOffsetY = 5 * unit;
    ctx.shadowBlur = 2 * unit;
  }
  best.lines.forEach((line, i) => {
    const y = (i - (best.lines.length - 1) / 2) * best.dh;
    if (l.strokeWidth > 0) ctx.strokeText(line, tx, y, avail);
    ctx.fillText(line, tx, y, avail);
  });
}
function paintBubble(ctx, l, w, h, unit) {
  const rx = w / 2,
    ry = h / 2;
  ctx.lineWidth = l.strokeWidth * unit;
  ctx.strokeStyle = l.stroke;
  ctx.fillStyle = l.bg || '#ffffff';
  ctx.lineJoin = 'round';
  const paint = () => {
    ctx.fill();
    if (l.strokeWidth > 0) ctx.stroke();
  };
  if (l.kind === 'shout' || l.kind === 'cloud') {
    ctx.beginPath();
    const n = l.kind === 'shout' ? 38 : 160;
    for (let i = 0; i <= n; i++) {
      const a = (i * Math.PI * 2) / n,
        f = l.kind === 'shout' ? (i % 2 ? 0.85 : 1) : 0.925 + 0.075 * Math.cos(a * 10),
        x = Math.cos(a) * rx * f,
        y = Math.sin(a) * ry * f;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    paint();
  } else {
    round(ctx, -rx, -ry, w, h, l.kind === 'box' ? 4 * unit : 0.24 * h);
    paint();
  }
  if (l.tail === 'none' || l.kind === 'box') return;
  const k = l.tail === 'right' ? 1 : -1;
  if (l.kind === 'thought' || l.kind === 'cloud') {
    for (const [x, y, r] of [
      [0.27, 0.55, 0.09],
      [0.33, 0.69, 0.052],
    ]) {
      ctx.beginPath();
      ctx.arc(k * w * x, h * y, h * r, 0, Math.PI * 2);
      paint();
    }
  } else {
    ctx.beginPath();
    ctx.moveTo(k * w * 0.17, h * 0.47);
    ctx.lineTo(k * w * 0.43, h * 0.69);
    ctx.lineTo(k * w * 0.32, h * 0.47);
    paint();
  }
}
function drawSlot(ctx, im, src, slot, W, H) {
  const [x, y, w, h] = [slot[0] * W, slot[1] * H, slot[2] * W, slot[3] * H];
  const origW = src.naturalWidth || src.width,
    origH = src.naturalHeight || src.height;
  const sw = origW * im.cropW,
    sh = origH * im.cropH;
  const contain = im.fit ? im.fit === 'contain' : ART_IDS.includes(im.src);
  const fit = contain ? Math.min(w / sw, h / sh) : Math.max(w / sw, h / sh);
  const scale = fit * im.scale;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.translate(x + w * im.x, y + h * im.y);
  ctx.rotate((im.rotation * Math.PI) / 180);
  ctx.globalAlpha = im.opacity;
  ctx.drawImage(
    src,
    origW * im.cropX,
    origH * im.cropY,
    sw,
    sh,
    (-sw * scale) / 2,
    (-sh * scale) / 2,
    sw * scale,
    sh * scale,
  );
  ctx.restore();
}
async function applyFilter(base, key, t) {
  if (!t || key === 'original') return base;
  const w = base.width,
    h = base.height,
    out = surface(w, h),
    ctx = out.getContext('2d');
  ctx.drawImage(base, 0, 0);
  const filters = {
    grayscale: 'grayscale(1)',
    vintage: 'sepia(.85) contrast(.85) saturate(.9)',
    saturated: 'saturate(3)',
    'deep-fried': 'contrast(2.5) saturate(4) brightness(1.1)',
    red: 'sepia(1) saturate(6) hue-rotate(322deg)',
    blur: 'blur(' + Math.round(w * 0.012) + 'px)',
    invert: 'invert(1)',
    overexpose: 'contrast(.7) brightness(1.8)',
    cool: 'sepia(.75) saturate(2.5) hue-rotate(155deg)',
  };
  ctx.globalAlpha = t;
  if (['jpeg', 'mosaic', 'pixelate'].includes(key)) {
    const n = key === 'mosaic' ? 26 : key === 'pixelate' ? 70 : 150,
      small = surface(
        Math.max(1, Math.round((n * w) / Math.max(w, h))),
        Math.max(1, Math.round((n * h) / Math.max(w, h))),
      );
    small.getContext('2d').drawImage(base, 0, 0, small.width, small.height);
    ctx.imageSmoothingEnabled = key === 'jpeg';
    let source = small;
    if (key === 'jpeg') {
      source = new Image();
      source.src = small.toDataURL('image/jpeg', 0.08);
      await source.decode();
    }
    ctx.drawImage(source, 0, 0, w, h);
  } else if (key === 'fisheye') {
    const before = ctx.getImageData(0, 0, w, h),
      after = ctx.createImageData(w, h),
      src = before.data,
      dst = after.data;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const u = (2 * x) / w - 1,
          v = (2 * y) / h - 1,
          r = Math.min(1, Math.hypot(u, v)),
          s = 0.55 + 0.45 * r;
        const sx = clamp(Math.round(((u * s + 1) * w) / 2), 0, w - 1),
          sy = clamp(Math.round(((v * s + 1) * h) / 2), 0, h - 1);
        const j = (y * w + x) * 4,
          k = (sy * w + sx) * 4;
        for (let c = 0; c < 4; c++) dst[j + c] = src[k + c];
      }
    const warped = surface(w, h);
    warped.getContext('2d').putImageData(after, 0, 0);
    ctx.drawImage(warped, 0, 0);
  } else if (filters[key]) {
    if ('filter' in ctx) {
      ctx.filter = filters[key];
      ctx.drawImage(base, 0, 0);
    } else {
      const f = ctx.getImageData(0, 0, w, h),
        d = f.data;
      if (key === 'blur') {
        ctx.globalAlpha = 1 / 9;
        const amount = Math.max(1, Math.round(w * 0.012 * t));
        for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) ctx.drawImage(base, i * amount, j * amount);
      } else {
        for (let i = 0; i < d.length; i += 4) {
          const lum = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
          for (let k = 0; k < 3; k++) {
            const c = d[i + k];
            let v = c;
            if (key === 'grayscale') v = lum;
            if (key === 'invert') v = 255 - c;
            if (key === 'saturated') v = lum + (c - lum) * 3;
            if (key === 'vintage') v = lum * [1.19, 1.01, 0.82][k];
            if (key === 'deep-fried') v = (c - 128) * 2.5 + 128 + (c - lum) * 1.8;
            if (key === 'overexpose') v = c * 1.6 + 25;
            if (key === 'red') v = k === 0 ? lum + 115 : lum * 0.45;
            if (key === 'cool') v = k === 2 ? c + 55 : k === 0 ? c * 0.68 : c;
            d[i + k] = c + (v - c) * t;
          }
        }
        ctx.putImageData(f, 0, 0);
      }
    }
  }
  return out;
}
function geometry(ctx, l, w, h, base, W, H) {
  const unit = Math.min(W, H) / 1080,
    k = l.kind;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(unit, l.strokeWidth * unit);
  ctx.strokeStyle = l.color;
  ctx.fillStyle = l.color;
  const line = (x1, y1, x2, y2) => {
    ctx.beginPath();
    ctx.moveTo(x1 * w, y1 * h);
    ctx.lineTo(x2 * w, y2 * h);
    ctx.stroke();
  };
  if (k === 'magnifier' || k === 'zoom-box' || k === 'mosaic') {
    const roundLens = k === 'magnifier',
      sx = clamp(l.x * W - w / 4, 0, W - w / 2),
      sy = clamp(l.y * H - h / 4, 0, H - h / 2);
    ctx.save();
    ctx.beginPath();
    if (roundLens) ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, 2 * Math.PI);
    else ctx.rect(-w / 2, -h / 2, w, h);
    ctx.clip();
    if (k === 'mosaic') {
      const tiny = surface(8, 8);
      tiny
        .getContext('2d')
        .drawImage(
          base,
          clamp(l.x * W - w / 2, 0, W - w),
          clamp(l.y * H - h / 2, 0, H - h),
          w,
          h,
          0,
          0,
          8,
          8,
        );
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(tiny, -w / 2, -h / 2, w, h);
    } else ctx.drawImage(base, sx, sy, w / 2, h / 2, -w / 2, -h / 2, w, h);
    ctx.restore();
    if (k !== 'mosaic') {
      ctx.beginPath();
      if (roundLens) ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, 2 * Math.PI);
      else ctx.rect(-w / 2, -h / 2, w, h);
      ctx.stroke();
    }
    if (roundLens) line(0.35, 0.35, 0.58, 0.63);
  } else if (k === 'circle') {
    ctx.beginPath();
    ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, 2 * Math.PI);
    ctx.stroke();
  } else if (k === 'rectangle') ctx.strokeRect(-w / 2, -h / 2, w, h);
  else if (k === 'arrow') {
    line(-0.45, 0.4, 0.42, -0.35);
    line(0.08, -0.33, 0.42, -0.35);
    line(0.42, -0.35, 0.37, -0.02);
  } else if (k === 'lines') {
    line(-0.45, -0.4, -0.15, -0.08);
    line(0, -0.48, 0.05, -0.12);
    line(0.45, -0.35, 0.23, -0.05);
  } else if (k === 'censor') {
    ctx.fillStyle = '#151518';
    ctx.fillRect(-w / 2, -h * 0.19, w, h * 0.38);
  } else if (k === 'focus' || k === 'shock') {
    const n = k === 'focus' ? 30 : 13;
    ctx.fillStyle = k === 'focus' ? '#23202b' : '#ffe13a';
    for (let i = 0; i < n; i++) {
      const a = (i * 2 * Math.PI) / n,
        ax = Math.cos(a),
        ay = Math.sin(a);
      ctx.beginPath();
      ctx.moveTo(ax * w * 0.51, ay * h * 0.51);
      ctx.lineTo(ax * w * 0.24, ay * h * 0.24);
      ctx.lineTo(Math.cos(a + 0.09) * w * 0.49, Math.sin(a + 0.09) * h * 0.49);
      ctx.fill();
    }
  } else if (k === 'anger-lines') {
    ctx.strokeStyle = '#fa3f45';
    for (let i = 0; i < 4; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 2);
      ctx.beginPath();
      ctx.moveTo(w * 0.05, -h * 0.36);
      ctx.quadraticCurveTo(w * 0.06, 0, w * 0.32, -h * 0.05);
      ctx.stroke();
      ctx.restore();
    }
  } else {
    const symbol =
      l.type === 'sticker' ? (k === 'lightning' ? '⚡' : STICKERS[k]) : k === 'exclaim' ? '!' : '?';
    ctx.font = '900 ' + Math.min(w, h) * 0.85 + 'px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(symbol, 0, 0, w);
  }
}
function drawChat(ctx, p, profile, W, H) {
  const u = Math.min(W, H) / 1080;
  ctx.fillStyle = p.background;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#25212b';
  ctx.fillRect(0, 0, W, 0.12 * H);
  const r = Math.min(0.04 * H, 0.06 * W);
  ctx.save();
  ctx.beginPath();
  ctx.arc(0.055 * W + r, 0.06 * H, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.drawImage(profile, 0.055 * W, 0.06 * H - r, 2 * r, 2 * r);
  ctx.restore();
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.font = '800 ' + Math.min(52 * u, H * 0.05) + 'px ' + fonts.sans;
  ctx.fillText(p.chatName, 0.09 * W + 2 * r, 0.061 * H, 0.7 * W);
  if (!p.chatMessages.length) return;
  const rows = p.chatMessages;
  let size = Math.min(50 * u, H * 0.058),
    data,
    total;
  function measure() {
    ctx.font = '600 ' + size + 'px ' + fonts.sans;
    data = rows.map((m) => {
      const lines = wrap(ctx, m.text, W * 0.6);
      return {
        m,
        lines,
        width: Math.min(
          W * 0.71,
          Math.max(W * 0.13, ...lines.map((s) => ctx.measureText(s).width)) + size * 1.2,
        ),
        height: (lines.length * 1.28 + 0.65) * size,
      };
    });
    total = data.reduce((n, o) => n + o.height + size * 0.84, 0);
  }
  measure();
  for (let i = 0; i < 8 && total > 0.75 * H; i++) {
    size *= Math.min(0.94, (0.74 * H) / total);
    measure();
  }
  let y = 0.155 * H;
  for (const { m, lines, width, height } of data) {
    const left = m.side === 'left',
      x = left ? 0.055 * W : W * 0.945 - width;
    ctx.fillStyle = left ? p.chatLeft : p.chatRight;
    round(ctx, x, y, width, height, size * 0.45);
    ctx.fill();
    ctx.strokeStyle = '#342d3c';
    ctx.lineWidth = Math.max(1, 2 * u);
    ctx.stroke();
    ctx.font = '600 ' + size + 'px ' + fonts.sans;
    ctx.fillStyle = '#18151c';
    ctx.textAlign = 'left';
    lines.forEach((s, i) =>
      ctx.fillText(s, x + size * 0.55, y + size * (0.92 + i * 1.28), width - size * 0.95),
    );
    ctx.font = Math.max(6, size * 0.45) + 'px ' + fonts.sans;
    ctx.fillStyle = '#39323f';
    ctx.textAlign = left ? 'left' : 'right';
    ctx.fillText(m.time, left ? x + width + size * 0.16 : x - size * 0.16, y + height - size * 0.2);
    y += height + size * 0.84;
  }
}
async function background(canvas, p, imgs, profile, W, H) {
  const signature = JSON.stringify([
    W,
    H,
    p.layout,
    p.background,
    p.gutter,
    p.border,
    p.filter,
    p.filterIntensity,
    p.comicTitle,
    p.chatName,
    p.chatLeft,
    p.chatRight,
    p.layout === 'chat' ? p.chatMessages : [],
    p.images.map(({ src, ...settings }) => settings),
  ]);
  const cached = bgCache.get(canvas);
  if (
    cached?.signature === signature &&
    cached.profile === profile &&
    imgs.length === cached.imgs.length &&
    imgs.every((v, i) => v === cached.imgs[i])
  )
    return cached.base;
  let base = surface(W, H),
    ctx = base.getContext('2d');
  ctx.fillStyle = p.background;
  ctx.fillRect(0, 0, W, H);
  if (p.layout === 'chat') drawChat(ctx, p, profile, W, H);
  else {
    const slots = layoutSlots(p);
    slots.forEach((slot, i) => {
      if (!imgs.length) return;
      const at = i % imgs.length;
      drawSlot(ctx, p.images[at], imgs[at], slot, W, H);
      if (p.border) {
        ctx.lineWidth = p.border;
        ctx.strokeStyle = '#1d1921';
        ctx.strokeRect(slot[0] * W, slot[1] * H, slot[2] * W, slot[3] * H);
      }
    });
    if (p.layout === 'comic' && p.comicTitle) {
      ctx.fillStyle = '#1c1920';
      ctx.font = '900 ' + Math.min(H * 0.061, W * 0.07) + 'px ' + fonts.sans;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.fillText(p.comicTitle, W / 2, 0.052 * H, W * 0.94);
    }
    base = await applyFilter(base, p.filter, p.filterIntensity);
  }
  bgCache.set(canvas, { signature, imgs, profile, base });
  return base;
}
export async function renderProject(canvas, p) {
  const ticket = Symbol();
  tickets.set(canvas, ticket);
  const [W, H] = RATIOS[p.aspectRatio];
  const [imgs, profile] = await Promise.all([
    Promise.all(p.images.map((im) => loadImage(im.src))),
    p.layout === 'chat' ? loadImage(p.chatProfile) : null,
    ensureFonts(),
    document.fonts?.ready,
  ]);
  if (tickets.get(canvas) !== ticket) return canvas;
  const base = await background(canvas, p, imgs, profile, W, H);
  if (tickets.get(canvas) !== ticket) return canvas;
  if (canvas.width !== W) canvas.width = W;
  if (canvas.height !== H) canvas.height = H;
  // DOM canvases inherit CSS font-synthesis. Compose text on one detached surface
  // so the preview and downloaded image use exactly the same glyph outlines.
  // All drawing and the final copy are synchronous after the last await above.
  composition ??= surface(W, H);
  if (composition.width !== W) composition.width = W;
  if (composition.height !== H) composition.height = H;
  const ctx = composition.getContext('2d'),
    unit = Math.min(W, H) / 1080;
  ctx.clearRect(0, 0, W, H);
  ctx.drawImage(base, 0, 0);
  for (const l of p.elements) {
    ctx.save();
    ctx.translate(l.x * W, l.y * H);
    ctx.rotate((l.rotation * Math.PI) / 180);
    ctx.globalAlpha = l.opacity;
    if (l.type === 'text' || l.type === 'bubble') {
      if (l.type === 'bubble') paintBubble(ctx, l, l.w * W, l.h * H, unit);
      textBlock(ctx, l, l.w * W, l.h * H, unit);
    } else geometry(ctx, l, l.w * W, l.h * H, base, W, H);
    ctx.restore();
  }
  if (p.layout === 'chat') {
    ctx.save();
    ctx.fillStyle = '#25212b';
    ctx.fillRect(0, 0.945 * H, W, 0.055 * H);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 ' + Math.min(W * 0.036, H * 0.032) + 'px ' + fonts.sans;
    ctx.fillText('가상 대화 · 패러디', W / 2, H * 0.972);
    ctx.restore();
  }
  const output = canvas.getContext('2d');
  output.save();
  output.resetTransform();
  output.globalAlpha = 1;
  output.globalCompositeOperation = 'copy';
  output.drawImage(composition, 0, 0);
  output.restore();
  return canvas;
}
export async function projectBlob(p, { format = 'png', quality = 0.91 } = {}) {
  if (!p.images.length && !p.elements.length && p.layout !== 'chat' && !p.comicTitle)
    throw new Error('이미지나 편집 요소를 먼저 추가해 주세요.');
  const c = surface(1, 1);
  await renderProject(c, p);
  return new Promise((res, rej) =>
    c.toBlob(
      (b) => (b ? res(b) : rej(new Error('이미지 파일 생성에 실패했습니다.'))),
      format === 'jpeg' ? 'image/jpeg' : 'image/png',
      clamp(quality, 0, 1),
    ),
  );
}
export async function downloadProject(p, opts = {}) {
  const blob = await projectBlob(p, opts),
    url = URL.createObjectURL(blob),
    a = document.createElement('a');
  const name = (opts.filename || p.title || '나의 밈')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/\.(png|jpe?g)$/i, '')
    .slice(0, 100);
  a.href = url;
  a.download = name + (opts.format === 'jpeg' ? '.jpg' : '.png');
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return blob;
}
