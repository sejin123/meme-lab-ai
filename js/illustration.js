import { illustrationLimits, validateIllustration } from './scene-art.js';

const EXPORT_SCALE = 4;

/** Paint the validated scene once at export resolution, independent of device pixel ratio. */
export function renderIllustration(input) {
  const illustration = validateIllustration(input);
  const canvas = document.createElement('canvas');
  canvas.width = illustrationLimits.width * EXPORT_SCALE;
  canvas.height = illustrationLimits.height * EXPORT_SCALE;

  try {
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('그림을 그릴 Canvas를 준비할 수 없습니다.');
    context.scale(EXPORT_SCALE, EXPORT_SCALE);
    context.fillStyle = illustration.background;
    context.fillRect(0, 0, illustrationLimits.width, illustrationLimits.height);
    context.lineJoin = 'round';
    context.lineCap = 'round';

    for (const layer of illustration.paths) {
      const path = new Path2D(layer.d);
      if (layer.fill !== 'none') {
        context.fillStyle = layer.fill;
        context.fill(path);
      }
      if (layer.stroke !== 'none' && layer.strokeWidth > 0) {
        context.strokeStyle = layer.stroke;
        context.lineWidth = layer.strokeWidth;
        context.stroke(path);
      }
    }
    const png = canvas.toDataURL('image/png');
    if (!png.startsWith('data:image/png;base64,')) throw new Error('그림을 PNG로 변환하지 못했습니다.');
    return png;
  } finally {
    canvas.width = canvas.height = 1;
  }
}
