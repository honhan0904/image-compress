// Decodes, resizes and encodes one image at a time, off the main thread.
import { insertExif, isAnimated, readExif, sniff, stripMetadata } from './metadata.js';

const MIME = { jpeg: 'image/jpeg', webp: 'image/webp', avif: 'image/avif', png: 'image/png' };
const cache = {};
const load = async (name) => (cache[name] ??= (await import(`../vendor/${name}.js`)).default);

// AVIF looks as good as JPEG at a lower number, so one slider can serve both.
const avifQuality = (q) => Math.round(q <= 80 ? q * 0.72 : 57.6 + (q - 80) * 1.87);

async function encodePng(image, colors) {
  const UPNG = await load('upng');
  const raw = new Uint8Array(UPNG.encode([image.data.buffer], image.width, image.height, colors));
  return (await load('oxipng'))(raw, 2);
}

async function encodeLossy(image, format, quality) {
  if (format === 'avif') return (await load('avif'))(image, { quality: avifQuality(quality), speed: 8 });
  return (await load(format))(image, { quality });
}

function flatten(image, background) {
  const bg = [1, 3, 5].map((i) => parseInt(background.slice(i, i + 2), 16));
  const { data } = image;
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3] / 255;
    for (let c = 0; c < 3; c++) data[i + c] = data[i + c] * a + bg[c] * (1 - a);
    data[i + 3] = 255;
  }
}

/** Works out the source crop and the output size. */
export function plan(w, h, r) {
  const crop = { x: 0, y: 0, w, h };
  let scale = 1;
  if (r.mode === 'width' && r.width) scale = r.width / w;
  else if (r.mode === 'height' && r.height) scale = r.height / h;
  else if (r.mode === 'percent' && r.percent) scale = r.percent / 100;
  else if (r.mode === 'fit' && (r.width || r.height)) {
    scale = Math.min((r.width || Infinity) / w, (r.height || Infinity) / h);
  } else if (r.mode === 'exact' && r.width && r.height) {
    if (r.fill === 'crop') {
      const s = Math.min(w / r.width, h / r.height);
      crop.w = Math.max(1, Math.round(r.width * s));
      crop.h = Math.max(1, Math.round(r.height * s));
      crop.x = Math.floor((w - crop.w) / 2);
      crop.y = Math.floor((h - crop.h) / 2);
    }
    return { crop, width: r.width, height: r.height };
  }
  if (r.noEnlarge) scale = Math.min(1, scale);
  return { crop, width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

let pica;
async function resize(image, width, height) {
  if (image.width === width && image.height === height) return image;
  const Pica = await load('pica');
  pica ??= new Pica({ features: ['js', 'wasm'] });
  await pica.init();
  const out = await pica.resizeBuffer({
    src: image.data, width: image.width, height: image.height, toWidth: width, toHeight: height,
  });
  const data = new Uint8ClampedArray(out.buffer, out.byteOffset, out.byteLength).slice();
  return new ImageData(data, width, height);
}

// More than this only makes files bigger, not visibly better.
const MAX_TARGET_QUALITY = 85;

/** Best quality that fits; shrinks the image only when quality is not enough. */
async function encodeToTarget(base, format, s, target) {
  const canScale = s.resize.mode !== 'exact';
  const minQuality = canScale ? 25 : 1;
  let scale = 1;
  let smallest;
  for (let round = 0; round < 8; round++) {
    const image = await resize(base,
      Math.max(1, Math.round(base.width * scale)), Math.max(1, Math.round(base.height * scale)));
    const result = (bytes, quality) => ({ bytes, quality, width: image.width, height: image.height });
    if (format === 'png') {
      // Fewest colors first: if even that is too big, only shrinking helps.
      smallest = result(await encodePng(image, 64));
      if (smallest.bytes.length <= target) {
        for (const colors of [0, 256, 128]) {
          if (s.pngColors && (colors === 0 || colors > s.pngColors)) continue;
          const bytes = await encodePng(image, colors);
          if (bytes.length <= target) return result(bytes);
        }
        return smallest;
      }
    } else {
      smallest = result(await encodeLossy(image, format, minQuality), minQuality);
      if (smallest.bytes.length <= target) {
        let best = smallest;
        let [lo, hi] = [minQuality + 1, MAX_TARGET_QUALITY];
        while (lo <= hi) {
          const q = (lo + hi) >> 1;
          const bytes = await encodeLossy(image, format, q);
          if (bytes.length <= target) { best = result(bytes, q); lo = q + 1; } else hi = q - 1;
          if (bytes.length <= target && bytes.length > target * 0.96) break; // close enough
        }
        return best;
      }
    }
    if (!canScale || (image.width === 1 && image.height === 1)) break;
    scale *= Math.min(0.9, Math.max(0.2, Math.sqrt(target / smallest.bytes.length) * 0.95));
  }
  return { ...smallest, missed: true };
}

async function run({ file, bitmap, settings: s }) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniff(bytes);
  if (isAnimated(bytes, type)) return { status: 'animated', blob: file };

  if (!bitmap) {
    try { bitmap = await createImageBitmap(file); } catch { return { status: 'needs-bitmap', type }; }
  }
  const { width: srcWidth, height: srcHeight } = bitmap;
  const { crop, width, height } = plan(srcWidth, srcHeight, s.resize);
  const ctx = new OffscreenCanvas(crop.w, crop.h).getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, -crop.x, -crop.y);
  bitmap.close();
  let image = ctx.getImageData(0, 0, crop.w, crop.h);

  let format = s.format;
  // GIF, BMP, TIFF and SVG have no encoder here; PNG loses nothing.
  if (format === 'original') format = MIME[type] ? type : type === 'heic' ? 'jpeg' : 'png';
  const target = s.mode === 'target' ? s.targetKB * 1000 : 0;
  const base = { srcWidth, srcHeight, format };
  const done = (data, extra) => ({ status: 'done', ...base, blob: new Blob([data], { type: MIME[format] }), ...extra });

  // Same format and size: the source itself, cleaned, is a candidate.
  const untouched = format === type && width === srcWidth && height === srcHeight;
  const original = untouched ? (s.keepExif ? bytes : stripMetadata(bytes, type)) : null;
  if (original && target && original.length <= target) return done(original, { width, height, kept: true });

  if (format === 'jpeg') flatten(image, s.background);
  image = await resize(image, width, height);

  const exif = s.keepExif && format === 'jpeg' ? readExif(bytes) : null;
  let out;
  if (target) out = await encodeToTarget(image, format, s, Math.max(1, target - (exif?.segment.length ?? 0)));
  else if (format === 'png') out = { bytes: await encodePng(image, s.pngColors), width, height };
  else out = { bytes: await encodeLossy(image, format, s.quality), quality: s.quality, width, height };

  if (exif) out.bytes = insertExif(out.bytes, exif);
  if (original && !target && original.length <= out.bytes.length) {
    return done(original, { width, height, kept: true });
  }
  const { bytes: data, ...rest } = out;
  return done(data, rest);
}

self.onmessage = async ({ data }) => {
  try {
    self.postMessage({ id: data.id, ...(await run(data)) });
  } catch (error) {
    self.postMessage({ id: data.id, status: 'error', message: String(error?.message ?? error) });
  }
};
