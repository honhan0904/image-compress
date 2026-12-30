// Decodes, edits, resizes and encodes one image at a time, off the main thread.
import { drawEdited, editedSize, isEdited, plan, srcsetWidths } from './geometry.js';
import { insertExif, isAnimated, readExif, sniff, stripMetadata } from './metadata.js';
import { buildAnimation, changedArea } from './webp-animation.js';

const MIME = {
  jpeg: 'image/jpeg', webp: 'image/webp', avif: 'image/avif', png: 'image/png', jxl: 'image/jxl',
  svg: 'image/svg+xml', gif: 'image/gif',
};
const ENCODABLE = new Set(['jpeg', 'webp', 'avif', 'png', 'jxl']);

let useThreads = false;

const cache = {};
const load = async (name) => (cache[name] ??= (await import(`../vendor/${name}.js`)).default);

// --- Encoding -------------------------------------------------------------------

// AVIF looks as good as JPEG at a lower number, so one slider can serve both.
const avifQuality = (q) => Math.round(q <= 80 ? q * 0.72 : 57.6 + (q - 80) * 1.87);

async function encodePng(image, colors) {
  const UPNG = await load('upng');
  const raw = new Uint8Array(UPNG.encode([image.data.buffer], image.width, image.height, colors));
  return (await load('oxipng'))(raw, 2);
}

async function encodeLossy(image, format, quality) {
  if (format === 'avif') {
    // Threads take a moment to start, and tiles are what they share out.
    const threads = useThreads && image.width * image.height > 2e6;
    const encode = await load(threads ? 'avif-threads' : 'avif');
    const tiles = threads ? 1 : 0;
    return encode(image, { quality: avifQuality(quality), speed: 8, tileColsLog2: tiles, tileRowsLog2: tiles });
  }
  if (format === 'jxl') return (await load('jxl'))(image, { quality, effort: 5 });
  return (await load(format))(image, { quality });
}

// More than this only makes files bigger, not visibly better.
const MAX_TARGET_QUALITY = 85;

/** Best quality that fits; shrinks the image only when quality is not enough. */
async function encodeToTarget(base, format, s, target) {
  const canScale = s.resize.mode !== 'exact' && s.resize.mode !== 'multi';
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

async function encode(image, format, s, target) {
  const { width, height } = image;
  if (format === 'jpeg') {
    image = new ImageData(image.data.slice(), width, height);
    flatten(image, s.background);
  }
  if (target) return { format, ...(await encodeToTarget(image, format, s, target)) };
  if (format === 'png') return { format, bytes: await encodePng(image, s.pngColors), width, height };
  return { format, bytes: await encodeLossy(image, format, s.quality), quality: s.quality, width, height };
}

/** Tries several formats. Under a size limit they all fit, so more pixels, then quality, win. */
async function encodeSmallest(image, formats, s, target) {
  const results = [];
  for (const format of formats) results.push(await encode(image, format, s, target));
  const rank = target
    ? (a, b) => Boolean(a.missed) - Boolean(b.missed) || b.width - a.width
      || (b.quality ?? 0) - (a.quality ?? 0) || a.bytes.length - b.bytes.length
    : (a, b) => a.bytes.length - b.bytes.length;
  return results.sort(rank)[0];
}

// --- Pixels -----------------------------------------------------------------------

function flatten(image, background) {
  const bg = [1, 3, 5].map((i) => parseInt(background.slice(i, i + 2), 16));
  const { data } = image;
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3] / 255;
    for (let c = 0; c < 3; c++) data[i + c] = data[i + c] * a + bg[c] * (1 - a);
    data[i + 3] = 255;
  }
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

const context = (w, h) => new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });

/** Applies the edits and the crop of the resize setting, at source resolution. */
function pixels(source, w, h, size, edits, resizeSetting) {
  const { crop } = plan(size.width, size.height, resizeSetting);
  const ctx = context(crop.w, crop.h);
  drawEdited(ctx, source, w, h, edits, size.x + crop.x, size.y + crop.y);
  return ctx.getImageData(0, 0, crop.w, crop.h);
}

// --- Watermark -----------------------------------------------------------------------

let font;
function loadFont() {
  return font ??= Promise.all(['latin', 'vietnamese'].map(async (subset) => {
    const face = new FontFace('Roboto', `url(${new URL(`../vendor/fonts/roboto-${subset}.woff2`, import.meta.url)})`, {
      weight: '100 900',
      ...(subset === 'vietnamese' && { unicodeRange: 'U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0323,U+1EA0-1EF9,U+20AB' }),
    });
    self.fonts.add(await face.load());
  })).catch(() => {}); // the system font will do
}

let logo = { blob: null, bitmap: null };

async function watermark(image, mark, logoBlob) {
  const isText = mark.type === 'text' && mark.text.trim();
  if (!isText && !(mark.type === 'logo' && logoBlob)) return image;
  const { width, height } = image;
  const ctx = context(width, height);
  ctx.putImageData(image, 0, 0);
  const target = (width * mark.size) / 100; // mark width

  let w;
  let h;
  let draw;
  if (isText) {
    await loadFont();
    const setFont = (px) => { ctx.font = `500 ${px}px Roboto, sans-serif`; };
    setFont(100);
    const px = Math.max(8, Math.min(height / 2, (100 * target) / ctx.measureText(mark.text).width));
    setFont(px);
    w = ctx.measureText(mark.text).width;
    h = px;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = mark.color;
    ctx.shadowColor = 'rgb(0 0 0 / .5)';
    ctx.shadowBlur = px / 12;
    draw = (x, y) => ctx.fillText(mark.text, x, y + h / 2);
  } else {
    if (logo.blob?.size !== logoBlob.size || logo.id !== mark.logoId) {
      logo = { blob: logoBlob, id: mark.logoId, bitmap: await createImageBitmap(logoBlob) };
    }
    const { bitmap } = logo;
    const k = Math.min(target / bitmap.width, height / 2 / bitmap.height);
    [w, h] = [bitmap.width * k, bitmap.height * k];
    ctx.imageSmoothingQuality = 'high';
    draw = (x, y) => ctx.drawImage(bitmap, x, y, w, h);
  }

  ctx.globalAlpha = mark.opacity / 100;
  if (mark.position === 'tile') {
    ctx.translate(width / 2, height / 2);
    ctx.rotate(-Math.PI / 6);
    const reach = Math.hypot(width, height) / 2;
    const [stepX, stepY] = [w * 1.5, h * 1.5 + w * 0.4];
    for (let row = -Math.ceil(reach / stepY); row * stepY < reach; row++) {
      for (let x = -reach - w + (row & 1 ? stepX / 2 : 0); x < reach; x += stepX) draw(x, row * stepY);
    }
  } else {
    const margin = Math.min(width, height) * 0.03;
    const [v, c] = mark.position; // for example "br": bottom, right
    draw(
      c === 'l' ? margin : c === 'r' ? width - w - margin : (width - w) / 2,
      v === 't' ? margin : v === 'b' ? height - h - margin : (height - h) / 2,
    );
  }
  return ctx.getImageData(0, 0, width, height);
}

const hasWatermark = (s, logoBlob) =>
  (s.watermark.type === 'text' && Boolean(s.watermark.text.trim())) || (s.watermark.type === 'logo' && Boolean(logoBlob));

// --- Special inputs --------------------------------------------------------------------

/** Removes what a vector file does not need. It stays a vector. */
async function optimizeSvg(file) {
  const { optimize } = await import('../vendor/svgo.js');
  const source = await file.text();
  const { data } = optimize(source, { multipass: true });
  const best = data.length < source.length ? data : source;
  const root = best.match(/<svg[^>]*>/i)?.[0] ?? '';
  const box = root.match(/viewBox="\s*[-\d.e]+[\s,]+[-\d.e]+[\s,]+([\d.e]+)[\s,]+([\d.e]+)/i);
  const side = (name, i) => Math.round(parseFloat(root.match(new RegExp(`\\s${name}="([\\d.]+)(px)?"`))?.[1] ?? box?.[i] ?? 0));
  const [width, height] = [side('width', 1), side('height', 2)];
  return {
    status: 'done', format: 'svg', width, height, srcWidth: width, srcHeight: height, vector: true,
    kept: best === source, blob: new Blob([best], { type: MIME.svg }),
  };
}

/** Re-encodes GIF, APNG or animated WebP as an animated WebP. */
async function encodeAnimation(bytes, type, s, edits, logoBlob, target) {
  const decoder = new ImageDecoder({ data: bytes, type: MIME[type], preferAnimation: true });
  await decoder.tracks.ready;
  await decoder.completed;
  const { frameCount, repetitionCount } = decoder.tracks.selectedTrack;
  const loops = Number.isFinite(repetitionCount) ? Math.min(65535, repetitionCount + 1) : 0;
  const toWebp = await load('webp');

  const attempt = async (quality, scale) => {
    const frames = [];
    let previous;
    let info;
    for (let i = 0; i < frameCount; i++) {
      const { image: frame } = await decoder.decode({ frameIndex: i });
      const [w, h] = [frame.displayWidth, frame.displayHeight];
      const size = editedSize(w, h, edits);
      const planned = plan(size.width, size.height, s.resize);
      const width = Math.max(1, Math.round(planned.width * scale));
      const height = Math.max(1, Math.round(planned.height * scale));
      const duration = Math.round((frame.duration ?? 0) / 1000);
      let image = pixels(frame, w, h, size, edits, s.resize);
      frame.close();
      image = await watermark(await resize(image, width, height), s.watermark, logoBlob);
      info ??= { width, height, srcWidth: w, srcHeight: h };

      const area = previous ? changedArea(previous.data, image.data, width, height) : { x: 0, y: 0, width, height };
      // Browsers show frames of 10 ms or less for 100 ms.
      const shown = duration <= 10 ? 100 : duration;
      if (!area) { frames.at(-1).duration += shown; continue; }
      const part = context(area.width, area.height);
      part.putImageData(image, -area.x, -area.y);
      // Flat graphics, common in GIFs, are often smaller without any loss.
      const pixelData = part.getImageData(0, 0, area.width, area.height);
      const lossy = await toWebp(pixelData, { quality });
      const lossless = await toWebp(pixelData, { quality: 75, lossless: 1 });
      const webp = lossless.length < lossy.length ? lossless : lossy;
      frames.push({ ...area, webp, duration: shown });
      previous = image;
    }
    return { ...info, quality, bytes: buildAnimation(frames, info.width, info.height, loops) };
  };

  try {
    if (!target) return await attempt(s.quality, 1);
    let out;
    const canScale = s.resize.mode !== 'exact';
    for (let scale = 1; ; scale *= 0.7) {
      for (const quality of [75, 50, 30]) {
        out = await attempt(quality, scale);
        if (out.bytes.length <= target) return out;
      }
      if (!canScale || scale < 0.1) return { ...out, missed: true };
    }
  } finally {
    decoder.close();
  }
}

// --- One image -------------------------------------------------------------------------------

async function run({ file, bitmap, settings: s, logo: logoBlob }) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniff(bytes);
  const { edits } = s;
  const edited = isEdited(edits) || hasWatermark(s, logoBlob);
  const target = s.mode === 'target' ? s.targetKB * 1000 : 0;
  const single = s.resize.mode === 'multi' ? { ...s, resize: { mode: 'none' } } : s;

  if (isAnimated(bytes, type)) {
    if (s.animated === 'keep' || typeof ImageDecoder === 'undefined' || !(await ImageDecoder.isTypeSupported(MIME[type]))) {
      return { status: 'animated', blob: file };
    }
    const { bytes: data, ...rest } = await encodeAnimation(bytes, type, single, edits, logoBlob, target);
    const sameSize = rest.width === rest.srcWidth && rest.height === rest.srcHeight;
    if (!edited && sameSize && data.length >= bytes.length) return { status: 'animated', blob: file };
    return { status: 'done', format: 'webp', animation: true, blob: new Blob([data], { type: MIME.webp }), ...rest };
  }

  const wantsSame = s.format === 'original' || s.format === 'auto';
  if (type === 'svg' && wantsSame && !edited) return optimizeSvg(file);

  if (!bitmap) {
    try {
      bitmap = type === 'jxl' ? await decodeJxl(bytes) : await createImageBitmap(file);
    } catch { return { status: 'needs-bitmap', type }; }
  }
  const { width: srcWidth, height: srcHeight } = bitmap;
  const size = editedSize(srcWidth, srcHeight, edits);
  const { width, height } = plan(size.width, size.height, single.resize);
  const base = pixels(bitmap, srcWidth, srcHeight, size, edits, single.resize);
  bitmap.close();

  // GIF, BMP and TIFF have no encoder here; PNG loses nothing.
  const same = ENCODABLE.has(type) ? type : type === 'heic' ? 'jpeg' : 'png';
  const formats = s.format === 'auto' ? ['avif', 'webp', ...(same === 'png' ? ['png'] : [])]
    : [s.format === 'original' ? same : s.format];

  const exif = s.keepExif && formats[0] === 'jpeg' ? readExif(bytes) : null;
  const room = target && Math.max(1, target - (exif?.segment.length ?? 0));
  const finish = (out) => {
    if (exif) out.bytes = insertExif(out.bytes, exif);
    const { bytes: data, ...rest } = out;
    return { ...rest, blob: new Blob([data], { type: MIME[out.format] }) };
  };
  const common = { status: 'done', srcWidth, srcHeight };

  if (s.resize.mode === 'multi') {
    let chosen = formats;
    const all = [];
    for (const w of srcsetWidths(s.resize.widths, width)) {
      const h = Math.max(1, Math.round((height * w) / width));
      const image = await watermark(await resize(base, w, h), s.watermark, logoBlob);
      const out = await encodeSmallest(image, chosen, s, room);
      chosen = [out.format]; // one srcset, one format
      all.push(finish(out));
    }
    return { ...common, ...all[0], variants: all.slice(1), missed: all.some((v) => v.missed) };
  }

  // When nothing about the picture changes, the source itself, cleaned, is a candidate.
  const untouched = !edited && width === srcWidth && height === srcHeight
    && ENCODABLE.has(type) && (s.format === 'auto' || formats[0] === type);
  const original = untouched ? (s.keepExif ? bytes : stripMetadata(bytes, type)) : null;
  const keep = () => ({ ...common, width, height, format: type, kept: true, blob: new Blob([original], { type: MIME[type] }) });
  if (original && target && original.length <= target && s.format !== 'auto') return keep();

  const image = await watermark(await resize(base, width, height), s.watermark, logoBlob);
  const out = finish(await encodeSmallest(image, formats, s, room));
  if (original && original.length <= (target || Infinity) && original.length <= out.blob.size) return keep();
  return { ...common, ...out };
}

async function decodeJxl(bytes) {
  return createImageBitmap(await (await load('jxl-decode'))(bytes));
}

/** A PNG copy of a JPEG XL file, for browsers that cannot show the format. */
async function preview(file) {
  const bitmap = await decodeJxl(new Uint8Array(await file.arrayBuffer()));
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  canvas.getContext('2d').drawImage(bitmap, 0, 0);
  return { status: 'preview', blob: await canvas.convertToBlob({ type: 'image/png' }) };
}

self.onmessage = async ({ data }) => {
  useThreads = Boolean(data.threads) && self.crossOriginIsolated;
  try {
    self.postMessage(await (data.preview ? preview(data.preview) : run(data)));
  } catch (error) {
    self.postMessage({ status: 'error', message: String(error?.message ?? error) });
  }
};
