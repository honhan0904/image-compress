// Byte-level helpers: file type detection, animation detection, EXIF
// inspection, and lossless metadata removal. No DOM, usable in workers.

const ascii = (b, o, n) => String.fromCharCode(...b.subarray(o, o + n));
const u16 = (b, o) => (b[o] << 8) | b[o + 1];
const u32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const u32le = (b, o) => ((b[o + 3] << 24) | (b[o + 2] << 16) | (b[o + 1] << 8) | b[o]) >>> 0;

function concat(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** Detects the real format from the first bytes, not from the file name. */
export function sniff(b) {
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpeg';
  if (u32(b, 0) === 0x89504e47) return 'png';
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'webp';
  if (ascii(b, 0, 4) === 'GIF8') return 'gif';
  if (u16(b, 0) === 0xff0a || (u32(b, 0) === 12 && ascii(b, 4, 4) === 'JXL ')) return 'jxl';
  if (ascii(b, 0, 2) === 'BM') return 'bmp';
  if (['II*\0', 'MM\0*'].includes(ascii(b, 0, 4))) return 'tiff';
  if (ascii(b, 4, 4) === 'ftyp') {
    const brands = ascii(b, 8, Math.min(u32(b, 0), 64) - 8);
    if (/avi[fs]/.test(brands)) return 'avif';
    if (/hei[cxms]|hev[cx]|mif1|msf1/.test(brands)) return 'heic';
  }
  if (/<svg[\s>]/i.test(ascii(b, 0, Math.min(b.length, 4096)))) return 'svg';
  return 'unknown';
}

/** Yields {type, start, end} for every PNG or WebP chunk. */
function* chunks(b, type) {
  if (type === 'png') {
    for (let o = 8; o + 12 <= b.length;) {
      const end = o + 12 + u32(b, o);
      yield { type: ascii(b, o + 4, 4), start: o, end };
      o = end;
    }
  } else {
    for (let o = 12; o + 8 <= b.length;) {
      const size = u32le(b, o + 4);
      const end = o + 8 + size + (size & 1);
      yield { type: ascii(b, o, 4), start: o, end };
      o = end;
    }
  }
}

function gifFrames(b) {
  let o = 13 + (b[10] & 0x80 ? 3 << ((b[10] & 7) + 1) : 0);
  let frames = 0;
  const skipBlocks = () => { while (o < b.length && b[o]) o += b[o] + 1; o++; };
  while (o < b.length && frames < 2) {
    if (b[o] === 0x21) { o += 2; skipBlocks(); }
    else if (b[o] === 0x2c) {
      frames++;
      o += 10 + (b[o + 9] & 0x80 ? 3 << ((b[o + 9] & 7) + 1) : 0) + 1;
      skipBlocks();
    } else break;
  }
  return frames;
}

/** Re-encoding would silently keep only the first frame of these. */
export function isAnimated(b, type) {
  if (type === 'gif') return gifFrames(b) > 1;
  if (type === 'avif') return ascii(b, 8, 4) === 'avis';
  if (type === 'png' || type === 'webp') {
    for (const c of chunks(b, type)) {
      if (c.type === 'acTL' || c.type === 'ANIM') return true;
      if (c.type === 'IDAT' || c.type === 'VP8 ' || c.type === 'VP8L') return false;
    }
  }
  return false;
}

/** Yields JPEG segments. Compressed scan data is part of its SOS segment. */
function* segments(b) {
  let o = 2;
  while (o + 4 <= b.length && b[o] === 0xff) {
    const marker = b[o + 1];
    if (marker === 0xff) { o++; continue; } // fill byte
    if (marker === 0xd9) { yield { marker, start: o, end: o + 2 }; return; }
    let end = o + 2 + u16(b, o + 2);
    if (marker === 0xda) {
      while (end < b.length && !(b[end] === 0xff && b[end + 1] !== 0 && b[end + 1] !== 0xff
        && !(b[end + 1] >= 0xd0 && b[end + 1] <= 0xd7))) end++;
    }
    end = Math.min(end, b.length);
    yield { marker, start: o, end };
    o = end;
  }
  if (o + 2 <= b.length && b[o] === 0xff && b[o + 1] === 0xd9) yield { marker: 0xd9, start: o, end: o + 2 };
}

const isExif = (b, s) => s.marker === 0xe1 && ascii(b, s.start + 4, 6) === 'Exif\0\0';

/** Reads the few EXIF facts the UI needs from a JPEG. Null if there is none. */
export function readExif(b) {
  if (sniff(b) !== 'jpeg') return null;
  for (const s of segments(b)) {
    if (s.marker === 0xda) return null;
    if (!isExif(b, s)) continue;
    const segment = b.slice(s.start, s.end);
    const info = { segment, orientation: 1, orientationAt: -1, gps: false, camera: '' };
    const t = 10; // TIFF header, relative to the segment
    const view = new DataView(segment.buffer);
    try {
      const le = ascii(segment, t, 2) === 'II';
      const ifd = t + view.getUint32(t + 4, le);
      for (let i = 0, n = view.getUint16(ifd, le); i < n; i++) {
        const e = ifd + 2 + i * 12;
        const tag = view.getUint16(e, le);
        if (tag === 0x0112) {
          info.orientation = view.getUint16(e + 8, le);
          info.orientationAt = e + 8;
          info.littleEndian = le;
        } else if (tag === 0x8825) {
          // Many cameras write an empty GPS block: look for a latitude.
          const g = t + view.getUint32(e + 8, le);
          for (let j = 0, m = view.getUint16(g, le); j < m; j++) {
            if (view.getUint16(g + 2 + j * 12, le) === 2) info.gps = true;
          }
        } else if (tag === 0x0110) {
          const len = view.getUint32(e + 4, le);
          const at = len > 4 ? t + view.getUint32(e + 8, le) : e + 8;
          info.camera = ascii(segment, at, len).replace(/\0[^]*$/, '').trim();
        }
      }
    } catch { /* damaged EXIF: keep what was read */ }
    return info;
  }
  return null;
}

/** Puts EXIF into a freshly encoded JPEG whose pixels are already upright. */
export function insertExif(jpeg, exif) {
  const segment = exif.segment.slice();
  if (exif.orientationAt > 0) {
    new DataView(segment.buffer).setUint16(exif.orientationAt, 1, exif.littleEndian);
  }
  return concat([jpeg.subarray(0, 2), segment, jpeg.subarray(2)]);
}

const orientationOnly = (value) => new Uint8Array([
  0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, // APP1, "Exif"
  0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, // TIFF header, one entry
  0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, value, 0, 0, 0, 0, 0, 0,
]);

/**
 * Removes EXIF, GPS, XMP, comments and embedded extra images without touching
 * the pixels. Color profile and orientation stay, as they change how the image
 * looks. Returns null for formats it cannot clean.
 */
export function stripMetadata(b, type) {
  if (type === 'jpeg') {
    const orientation = readExif(b)?.orientation ?? 1;
    const parts = [b.subarray(0, 2)];
    if (orientation > 1 && orientation <= 8) parts.push(orientationOnly(orientation));
    let ended = false;
    for (const s of segments(b)) {
      const m = s.marker;
      const icc = m === 0xe2 && ascii(b, s.start + 4, 11) === 'ICC_PROFILE';
      const isApp = m >= 0xe0 && m <= 0xef;
      if (m === 0xfe || (isApp && m !== 0xe0 && m !== 0xee && !icc)) continue;
      parts.push(b.subarray(s.start, s.end));
      if (m === 0xd9) ended = true;
    }
    return ended ? concat(parts) : null;
  }
  if (type === 'png') {
    const drop = new Set(['eXIf', 'tEXt', 'iTXt', 'zTXt', 'tIME']);
    const parts = [b.subarray(0, 8)];
    for (const c of chunks(b, type)) {
      if (!drop.has(c.type)) parts.push(b.subarray(c.start, c.end));
      if (c.type === 'IEND') return concat(parts);
    }
    return null;
  }
  if (type === 'webp') {
    const parts = [b.slice(0, 12)];
    for (const c of chunks(b, type)) {
      if (c.type === 'EXIF' || c.type === 'XMP ') continue;
      const chunk = b.slice(c.start, c.end);
      if (c.type === 'VP8X') chunk[8] &= ~0x0c; // clear the EXIF and XMP flags
      parts.push(chunk);
    }
    const out = concat(parts);
    new DataView(out.buffer).setUint32(4, out.length - 8, true);
    return out;
  }
  return null;
}
