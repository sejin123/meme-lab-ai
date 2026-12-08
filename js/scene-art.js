// Geometry shared by the Worker and the browser rasterizer. No SVG markup is accepted.
export const illustrationLimits = Object.freeze({
  width: 480, height: 360, minPaths: 3, maxPaths: 48, pathChars: 1200, totalChars: 12000, colors: 16,
});
const arity = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
const hex = /^#[0-9a-f]{6}$/i;
const commandToken = /^[MLHVCSQTAZ]$/i;
const numericToken = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;
const geometryTokens = /[a-zA-Z]|[+-]?(?:\d+\.?\d*|\.\d+)|[^ \t\r\n]/g;
function invalid() { throw new Error('생성된 그림의 색상이나 경로 형식을 확인할 수 없습니다.'); }
function checkRecord(value, fields) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).length !== fields.length || fields.some((k) => !Object.hasOwn(value, k))) invalid();
}
function bound(x, max) {
  if (!Number.isFinite(x) || x < -max || x > 2 * max) invalid();
}
function validatePath(d) {
  if (typeof d !== 'string' || !d.trim() || d.length > illustrationLimits.pathChars) invalid();
  const lexemes = d.match(geometryTokens) || [];
  const tokens = [];
  for (let i = 0; i < lexemes.length; i++) {
    const t = lexemes[i];
    if (t === ',') {
      // SVG commas separate numbers, never commands.
      if (!numericToken.test(lexemes[i - 1]) || !numericToken.test(lexemes[i + 1])) invalid();
    } else if (commandToken.test(t)) {
      tokens.push(t);
    } else {
      const n = Number(t);
      if (!numericToken.test(t) || !Number.isFinite(n) || Math.abs(n) > 960) invalid();
      tokens.push(t);
    }
  }
  if (tokens[0] !== 'M' && tokens[0] !== 'm') invalid();
  let i = 0, cmd = '', x = 0, y = 0, startX = 0, startY = 0, draws = false;
  while (i < tokens.length) {
    if (commandToken.test(tokens[i])) cmd = tokens[i++];
    const op = cmd.toUpperCase();
    if (!Object.hasOwn(arity, op)) invalid();
    if (op === 'Z') {
      x = startX; y = startY; cmd = ''; continue;
    }
    const count = arity[op];
    const group = tokens.slice(i, i + count);
    if (group.length !== count || group.some((v) => commandToken.test(v))) invalid();
    const values = group.map(Number);
    i += count;
    const relative = op !== cmd, ox = relative ? x : 0, oy = relative ? y : 0;
    if (op === 'H') { x = ox + values[0]; bound(x, 480); }
    else if (op === 'V') { y = oy + values[0]; bound(y, 360); }
    else {
      let firstPoint = 0;
      if (op === 'A') {
        const [rx, ry, degrees] = values;
        if (rx < 0 || ry < 0 || Math.abs(degrees) > 360 ||
            !['0', '1'].includes(group[3]) || !['0', '1'].includes(group[4])) invalid();
        firstPoint = 5;
      }
      // Every control point is relative to the beginning of this group.
      for (let j = firstPoint; j < values.length; j += 2) {
        x = ox + values[j]; y = oy + values[j + 1];
        bound(x, 480); bound(y, 360);
      }
    }
    if (op === 'M') {
      startX = x; startY = y;
      cmd = relative ? 'l' : 'L'; // Subsequent coordinate pairs are implicit lines.
    } else draws = true;
  }
  if (!draws) invalid();
  return d.trim();
}
export function validateIllustration(value) {
  checkRecord(value, ['background', 'paths']);
  if (typeof value.background !== 'string' || !hex.test(value.background) ||
      !Array.isArray(value.paths) || value.paths.length < illustrationLimits.minPaths ||
      value.paths.length > illustrationLimits.maxPaths) invalid();
  const background = value.background.toUpperCase(), palette = new Set([background]);
  let length = 0;
  const paths = value.paths.map((path) => {
    checkRecord(path, ['d', 'fill', 'stroke', 'strokeWidth']);
    for (const paint of [path.fill, path.stroke]) {
      if (paint === 'none') continue;
      if (typeof paint !== 'string' || !hex.test(paint)) invalid();
      palette.add(paint.toUpperCase());
    }
    if (!Number.isFinite(path.strokeWidth) || path.strokeWidth < 0 || path.strokeWidth > 16 ||
        (path.fill === 'none' && (path.stroke === 'none' || path.strokeWidth === 0))) invalid();
    const d = validatePath(path.d);
    length += path.d.length;
    if (length > illustrationLimits.totalChars || palette.size > illustrationLimits.colors) invalid();
    return { d, fill: path.fill, stroke: path.stroke, strokeWidth: path.strokeWidth };
  });
  const visiblePaint = (p) => p !== 'none' && p.toUpperCase() !== background;
  if (!paths.some((p) => visiblePaint(p.fill) || (p.strokeWidth > 0 && visiblePaint(p.stroke)))) invalid();
  return { background: value.background, paths };
}
