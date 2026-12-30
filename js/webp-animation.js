// Joins separately encoded still WebP images into one animated WebP.
// Format: https://developers.google.com/speed/webp/docs/riff_container

const ascii = (text) => Uint8Array.from(text, (c) => c.charCodeAt(0));
const le = (value, bytes) => Uint8Array.from({ length: bytes }, (_, i) => (value >>> (8 * i)) & 255);

function concat(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

function chunk(name, ...parts) {
  const body = concat(parts);
  return concat([ascii(name), le(body.length, 4), body, new Uint8Array(body.length & 1)]);
}

/** The image data chunks (ALPH, VP8, VP8L) of a still WebP file. */
function imageChunks(webp) {
  const view = new DataView(webp.buffer, webp.byteOffset, webp.byteLength);
  const parts = [];
  for (let o = 12; o + 8 <= webp.length;) {
    const name = String.fromCharCode(...webp.subarray(o, o + 4));
    const size = view.getUint32(o + 4, true);
    const end = o + 8 + size + (size & 1);
    if (['ALPH', 'VP8 ', 'VP8L'].includes(name)) parts.push(webp.subarray(o, end));
    o = end;
  }
  return parts;
}

/**
 * The part of the frame that differs from the previous one, with even x and y
 * as the format requires. Null if nothing changed.
 */
export function changedArea(previous, current, width, height) {
  const a = new Uint32Array(previous.buffer, previous.byteOffset, width * height);
  const b = new Uint32Array(current.buffer, current.byteOffset, width * height);
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      if (a[i] === b[i]) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      bottom = y;
    }
  }
  if (right < 0) return null;
  left &= ~1;
  top &= ~1;
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

/**
 * @param {{webp: Uint8Array, x: number, y: number, width: number, height: number, duration: number}[]} frames
 *   duration in milliseconds; each frame replaces the pixels it covers
 * @param {number} loops 0 means forever
 */
export function buildAnimation(frames, width, height, loops) {
  const body = [
    ascii('WEBP'),
    chunk('VP8X', le(0x12, 4), le(width - 1, 3), le(height - 1, 3)), // animation + alpha
    chunk('ANIM', le(0, 4), le(loops, 2)),
    ...frames.map((f) => chunk('ANMF',
      le(f.x / 2, 3), le(f.y / 2, 3), le(f.width - 1, 3), le(f.height - 1, 3), le(f.duration, 3),
      le(0x02, 1), // do not blend, do not dispose
      ...imageChunks(f.webp))),
  ];
  const data = concat(body);
  return concat([ascii('RIFF'), le(data.length, 4), data]);
}
