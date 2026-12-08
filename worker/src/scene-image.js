const MODEL = '@cf/black-forest-labs/flux-1-schnell';
const MAX_BYTES = 4 * 1024 * 1024;

function validSize(width, height) {
  return width > 0 && height > 0 && Math.max(width, height) <= 4096 && width * height <= 8_000_000;
}

// Accept a bounded raster returned by the binding. Never fetch an image URL from a model.
export function imageDataUrl(encoded) {
  if (typeof encoded !== 'string' || !encoded.length || encoded.length > 4 * Math.ceil(MAX_BYTES / 3) ||
      encoded.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return null;
  const bytes = atob(encoded);
  if (bytes.length > MAX_BYTES) return null;
  const u16 = i => bytes.charCodeAt(i) * 256 + bytes.charCodeAt(i + 1);
  const u32 = i => u16(i) * 65536 + u16(i + 2);

  if (bytes.startsWith('\x89PNG\r\n\x1a\n') && u32(8) === 13 && bytes.slice(12, 16) === 'IHDR' &&
      validSize(u32(16), u32(20))) {
    let hasPixels = false;
    for (let i = 33; i + 12 <= bytes.length;) {
      const size = u32(i), type = bytes.slice(i + 4, i + 8);
      i += size + 12;
      if (i > bytes.length) return null;
      if (type === 'IDAT' && size > 0) hasPixels = true;
      if (type === 'IEND') return hasPixels && size === 0 && i === bytes.length ? 'data:image/png;base64,' + encoded : null;
    }
  }

  if (u16(0) !== 0xffd8 || u16(bytes.length - 2) !== 0xffd9) return null;
  let framed = false;
  for (let i = 2; i + 4 < bytes.length;) {
    if (bytes.charCodeAt(i++) !== 0xff) return null;
    while (bytes.charCodeAt(i) === 0xff) i++;
    const marker = bytes.charCodeAt(i++), size = u16(i);
    if (size < 2 || i + size > bytes.length - 2) return null;
    if ([0xc0, 0xc1, 0xc2].includes(marker)) {
      if (size < 8 || !validSize(u16(i + 5), u16(i + 3))) return null;
      framed = true;
    }
    if (marker === 0xda) return framed && size >= 6 && i + size < bytes.length - 2 ? 'data:image/jpeg;base64,' + encoded : null;
    i += size;
  }
  return null;
}

/** Return one FLUX raster or null so the caller can use its existing illustration. */
export async function generateSceneImage(ai, visualBrief, signal, timeoutMs = 18_000) {
  signal?.throwIfAborted();
  const prompt = typeof visualBrief === 'string' ? visualBrief.trim() : '';
  if (typeof ai?.run !== 'function' || !prompt || prompt.length > 2048 || timeoutMs <= 0) return null;
  const deadline = AbortSignal.timeout(timeoutMs);
  const stop = signal ? AbortSignal.any([signal, deadline]) : deadline;
  let onStop;
  try {
    const interrupted = new Promise(resolve => {
      onStop = () => resolve(null);
      stop.addEventListener('abort', onStop, { once: true });
    });
    const response = await Promise.race([
      ai.run(MODEL, { prompt, steps: 4 }, { signal: stop }),
      interrupted,
    ]);
    signal?.throwIfAborted();
    return stop.aborted ? null : imageDataUrl(response?.image);
  } catch {
    signal?.throwIfAborted();
    return null;
  } finally {
    stop.removeEventListener('abort', onStop);
  }
}
