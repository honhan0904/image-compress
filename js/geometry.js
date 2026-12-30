// Rotation, flipping, cropping and output size. Shared by the page and the worker.
//
// Edits are { rotate: 0|90|180|270, flipX, flipY, crop: {x, y, w, h} }. The image
// is rotated clockwise, then flipped, then cropped; crop values are fractions.

export const NO_EDITS = Object.freeze({ rotate: 0, flipX: false, flipY: false, crop: Object.freeze({ x: 0, y: 0, w: 1, h: 1 }) });

export const isEdited = (e) => Boolean(e)
  && (e.rotate !== 0 || e.flipX || e.flipY || e.crop.x > 0 || e.crop.y > 0 || e.crop.w < 1 || e.crop.h < 1);

export function rotateRight({ rotate, flipX, flipY, crop }) {
  return {
    rotate: (rotate + 90) % 360,
    flipX: flipY, // a flip applied after rotation changes axis with the next turn
    flipY: flipX,
    crop: { x: 1 - crop.y - crop.h, y: crop.x, w: crop.h, h: crop.w },
  };
}

export const flipHorizontal = (e) => ({ ...e, flipX: !e.flipX, crop: { ...e.crop, x: 1 - e.crop.x - e.crop.w } });
export const flipVertical = (e) => ({ ...e, flipY: !e.flipY, crop: { ...e.crop, y: 1 - e.crop.y - e.crop.h } });

/** Pixel size after rotation, and the crop box within it. */
export function editedSize(w, h, edits) {
  const e = edits ?? NO_EDITS;
  const [fullW, fullH] = e.rotate % 180 ? [h, w] : [w, h];
  const x = Math.min(fullW - 1, Math.round(e.crop.x * fullW));
  const y = Math.min(fullH - 1, Math.round(e.crop.y * fullH));
  return {
    fullW, fullH, x, y,
    width: Math.max(1, Math.min(fullW - x, Math.round(e.crop.w * fullW))),
    height: Math.max(1, Math.min(fullH - y, Math.round(e.crop.h * fullH))),
  };
}

/** Draws source (w × h) rotated and flipped, with (offsetX, offsetY) at the canvas origin. */
export function drawEdited(ctx, source, w, h, edits, offsetX = 0, offsetY = 0) {
  const e = edits ?? NO_EDITS;
  const [fullW, fullH] = e.rotate % 180 ? [h, w] : [w, h];
  ctx.save();
  ctx.translate(fullW / 2 - offsetX, fullH / 2 - offsetY);
  ctx.scale(e.flipX ? -1 : 1, e.flipY ? -1 : 1);
  ctx.rotate((e.rotate * Math.PI) / 180);
  ctx.drawImage(source, -w / 2, -h / 2, w, h);
  ctx.restore();
}

/** Works out the source crop and the output size for a resize setting. */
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

/** Widths for a srcset: those asked for that need no enlarging, largest first. */
export function srcsetWidths(asked, sourceWidth) {
  const fitting = [...new Set(asked)].filter((w) => w <= sourceWidth);
  return (fitting.length ? fitting : [sourceWidth]).sort((a, b) => b - a);
}
