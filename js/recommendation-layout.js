import { clamp } from './project.js';

// Composition is resolved once, when a new recommendation enters the editor.
// The results are ordinary editable image and layer properties in the saved project.
const looks = {
  classic:  { font: 'impact', align: 'center', lead: 84, punch: 108 },
  pov:      { font: 'sans',   align: 'left',   lead: 68, punch: 103 },
  variety:  { font: 'impact', align: 'left',   lead: 65, punch: 110 },
  thought:  { font: 'serif',  align: 'left',   lead: 66, punch: 88 },
  reaction: { font: 'impact', align: 'center', lead: 72, punch: 115 },
};
const ink = '#201e24', white = '#ffffff';

function luminance(color) {
  const [r, g, b] = color.slice(1).match(/../g).map((pair) => {
    const s = parseInt(pair, 16) / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const dark = luminance(a), light = luminance(b);
  return (Math.max(dark, light) + 0.05) / (Math.min(dark, light) + 0.05);
}
const opposite = (color) => contrast(color, white) > contrast(color, ink) ? white : ink;
function typeWidth(text, size) {
  return size * Array.from(text).reduce((n, ch) => n + (/\s/.test(ch) ? 0.32 : /[\x21-\x7e]/.test(ch) ? 0.59 : 1), 0);
}
function place(layer, left, top, width, height) {
  Object.assign(layer, { x: left + width / 2, y: top + height / 2, w: width, h: height });
}
function fitDrawing(project, left, top, width, height) {
  const image = project.images[0];
  // Both the original characters and generated scenes use a 480×360 artboard.
  const ratio = project.canvasWidth / project.canvasHeight;
  const naturalWidth = Math.min(1, (4 / 3) / ratio);
  const naturalHeight = naturalWidth * ratio / (4 / 3);
  Object.assign(image, { fit: 'contain', x: left + width / 2, y: top + height / 2,
    scale: Math.min(width / naturalWidth, height / naturalHeight) });
}

function captionStyle(project, layer, isPhoto, punch) {
  const look = looks[project.style];
  Object.assign(layer, { font: look.font, size: punch ? look.punch : look.lead, weight: punch ? 900 : 700,
    align: look.align, lineBreak: 'words', lineHeight: 1.11, rotation: 0, bg: '', shadow: false });
  if (project.style === 'pov' && punch) layer.font = 'impact';
  if (project.style === 'variety' && !punch) layer.font = 'sans';
  if (project.style === 'reaction' && punch) layer.rotation = -2;
  if (isPhoto || project.style === 'classic' || project.style === 'variety') {
    if (contrast(layer.color, layer.stroke) < 4.5) layer.stroke = opposite(layer.color);
    layer.strokeWidth = punch ? 8 : 6;
    if (project.style === 'variety' && !punch) {
      layer.bg = layer.stroke;
      layer.strokeWidth = 0;
    }
    return;
  }
  // A flat illustration background can carry open typography without a heavy outline.
  if (contrast(layer.color, project.background) < 4.5) {
    layer.color = contrast(layer.stroke, project.background) >= 4.5 ? layer.stroke : opposite(project.background);
  }
  const strongFilter = project.filter !== 'original' && project.filterIntensity > 0.6;
  layer.stroke = strongFilter ? opposite(layer.color) : layer.color;
  layer.strokeWidth = strongFilter ? 3 : project.style === 'thought' ? 1.5 : 0;
}

function stack(project, layers, box, align) {
  if (!layers.length) return;
  const [left, top, width, height] = box;
  const unit = Math.min(project.canvasWidth, project.canvasHeight) / 1080;
  const widths = layers.map((l) => {
    if (l.type === 'bubble') return clamp((typeWidth(l.text, l.size) + 76) * unit / project.canvasWidth, Math.min(0.24, width), width * 0.96);
    if (l.bg) return clamp((typeWidth(l.text, l.size) + 64) * unit / project.canvasWidth, Math.min(0.2, width), width);
    return width;
  });
  const ideal = layers.map((l, i) => {
    const textWidth = widths[i] * project.canvasWidth * (l.type === 'bubble' ? 0.76 : 0.92);
    const rows = Math.max(1, Math.ceil(typeWidth(l.text, l.size) * unit / textWidth));
    const padding = l.type === 'bubble' ? 1.70 : 1.26;
    return Math.max(0.035, rows * l.size * unit * padding / project.canvasHeight);
  });
  const gap = Math.min(0.012, height / (10 * layers.length));
  const sum = ideal.reduce((a, b) => a + b, 0);
  const scale = Math.min(1, (height - gap * (layers.length - 1)) / sum);
  let y = top + (height - sum * scale - gap * (layers.length - 1)) / 2;
  layers.forEach((l, i) => {
    const w = widths[i], h = ideal[i] * scale;
    const x = align === 'left' ? left : align === 'right' ? left + width - w : left + (width - w) / 2;
    place(l, x, y, w, h);
    y += h + gap;
  });
}

export function composeAIRecommendation(project, recommendation, { isPhoto = false } = {}) {
  if (project.layout !== 'single' || !project.images.length) return project;
  const count = Number(Boolean(recommendation.topText)) + Number(Boolean(recommendation.bottomText));
  const main = project.elements.slice(0, count);
  if (!main.length) return project;
  const last = main.at(-1), look = looks[project.style];
  const support = project.elements.slice(count).filter((l) => l.type === 'text' || l.type === 'bubble');
  main.forEach((l) => captionStyle(project, l, isPhoto, l === last));
  support.forEach((l) => {
    if (l.type === 'text') captionStyle(project, l, isPhoto, false);
    Object.assign(l, { size: 51, font: 'sans', lineBreak: 'words', weight: 700, rotation: 0, shadow: false });
    if (l.type === 'bubble') Object.assign(l, { tail: 'none', color: ink, stroke: ink, bg: white, strokeWidth: 2 });
  });
  const story = project.aspectRatio === '9:16', wide = project.aspectRatio === '16:9';
  const top = story ? 0.13 : 0.05, bottom = story ? 0.86 : 0.95;
  const all = [...main, ...support];
  if (isPhoto) {
    const hint = recommendation.textPosition || {};
    const side = hint.y > 0.28 && hint.y < 0.72 && (hint.x < 0.3 || hint.x > 0.7);
    if (side) {
      const width = wide ? 0.43 : 0.44;
      const left = hint.x < 0.5 ? 0.045 : 0.955 - width;
      stack(project, all, [left, 0.14, width, 0.72], look.align);
    } else {
      // Use the model's recommended region of negative space, including the second caption.
      const h = Math.min(0.35, 0.12 + 0.075 * all.length);
      const y = hint.y < 0.5 || hint.y === undefined ? top : bottom - h;
      const left = clamp((hint.x ?? 0.5) - 0.43, 0.035, 0.105);
      stack(project, all, [left, y, 0.86, h], look.align);
    }
  } else if (wide) {
    const rightArt = project.style === 'pov' || project.style === 'thought';
    fitDrawing(project, rightArt ? 0.48 : 0.02, 0.11, 0.50, 0.78);
    stack(project, all, [rightArt ? 0.04 : 0.55, 0.13, 0.41, 0.74], look.align);
  } else if (project.style === 'pov' || project.style === 'thought' || main.length === 1) {
    const below = project.style === 'thought' || (project.style === 'reaction' && main.length === 1);
    const textH = Math.min(0.36, 0.12 + 0.075 * all.length);
    const textY = below ? bottom - textH : top;
    stack(project, all, [0.07, textY, 0.86, textH], look.align);
    const artStart = below ? top : textY + textH + 0.015;
    const artEnd = below ? textY - 0.015 : bottom;
    fitDrawing(project, 0.03, artStart, 0.94, artEnd - artStart);
  } else {
    const topH = support.length ? 0.24 : 0.14, bottomH = 0.17;
    stack(project, [main[0], ...support], [0.065, top, 0.87, topH], look.align);
    stack(project, [last], [0.055, bottom - bottomH, 0.89, bottomH], look.align);
    const artStart = top + topH + 0.012, artEnd = bottom - bottomH - 0.012;
    fitDrawing(project, 0.03, artStart, 0.94, artEnd - artStart);
  }
  const ornaments = project.elements.filter((l) => l.type === 'sticker' || l.type === 'highlight');
  let corner = 0;
  for (const l of ornaments) {
    if (l.type === 'highlight' && ['circle', 'rectangle'].includes(l.kind)) {
      // These IDs carry no focal coordinates. Enclose the punchline instead of circling random pixels.
      const textW = typeWidth(last.text, last.size) * Math.min(project.canvasWidth, project.canvasHeight) / 1080 / project.canvasWidth;
      const width = Math.min(last.w, Math.max(0.16, textW + 0.055));
      const x = last.align === 'left' ? last.x - last.w / 2 + width / 2 : last.x;
      Object.assign(l, { x, y: last.y, w: width, h: last.h + 0.012, strokeWidth: 4 });
      continue;
    }
    const size = Math.min(project.canvasWidth, project.canvasHeight) * 0.11;
    const w = size / project.canvasWidth, h = size / project.canvasHeight;
    const im = project.images[0];
    const edge = isPhoto ? (last.y < 0.5 ? bottom - h : top) : Math.max(top, im.y - h / 2);
    const atLeft = !isPhoto && wide && im.x < 0.5;
    const x = atLeft ? 0.035 + corner * (w + 0.012) : 0.965 - w - corner * (w + 0.012);
    place(l, clamp(x, 0.02, 0.98 - w), edge, w, h);
    corner++;
  }
  return project;
}
