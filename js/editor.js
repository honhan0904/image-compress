// Crop, rotate and flip dialog for a single image.
import { drawEdited, flipHorizontal, flipVertical, isEdited, NO_EDITS, rotateRight } from './geometry.js';
import { t } from './i18n.js';

const $ = (id) => document.getElementById(id);
const ASPECTS = [0, 1, 4 / 3, 3 / 2, 16 / 9, 3 / 4, 9 / 16];
const ASPECT_NAMES = ['', '1:1', '4:3', '3:2', '16:9', '3:4', '9:16'];
const MAX_VIEW = 1600; // preview pixels, enough for any screen
const MIN_SIDE = 0.02;

let state = null; // { image, w, h, edits, aspect, resolve }

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const fullSize = () => (state.edits.rotate % 180 ? [state.h, state.w] : [state.w, state.h]);
/** The chosen aspect ratio in crop fractions. */
const unitAspect = () => { const [w, h] = fullSize(); return (state.aspect * h) / w; };

/** Resolves to the new edits, null for "none", or undefined if cancelled. */
export function editImage(image, edits) {
  $('aspects').replaceChildren(...ASPECTS.map((aspect, i) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip';
    chip.textContent = ASPECT_NAMES[i] || t('aspectFree');
    chip.addEventListener('click', () => { state.aspect = aspect; fitAspect(); render(); });
    return chip;
  }));
  return new Promise((resolve) => {
    state = { image, w: image.naturalWidth, h: image.naturalHeight, edits: edits ?? NO_EDITS, aspect: 0, resolve };
    render(true);
    $('editor').showModal();
    $('cropBox').focus({ focusVisible: false });
  });
}

function render(redraw = false) {
  const [w, h] = fullSize();
  const { crop } = state.edits;
  const frame = $('editorCanvas');
  if (redraw) {
    frame.style.setProperty('--w', w);
    frame.style.setProperty('--h', h);
    const k = Math.min(1, MAX_VIEW / Math.max(w, h));
    const canvas = frame.querySelector('canvas');
    canvas.width = Math.max(1, Math.round(w * k));
    canvas.height = Math.max(1, Math.round(h * k));
    const ctx = canvas.getContext('2d');
    ctx.scale(canvas.width / w, canvas.height / h);
    drawEdited(ctx, state.image, state.w, state.h, state.edits);
  }
  const box = $('cropBox').style;
  box.left = `${crop.x * 100}%`;
  box.top = `${crop.y * 100}%`;
  box.width = `${crop.w * 100}%`;
  box.height = `${crop.h * 100}%`;
  $('cropSize').textContent = `${Math.round(crop.w * w)} × ${Math.round(crop.h * h)}`;
  [...$('aspects').children].forEach((chip, i) => { chip.ariaPressed = ASPECTS[i] === state.aspect; });
}

const setCrop = (crop) => { state.edits = { ...state.edits, crop }; };

/** The largest box of the chosen shape, centered on the current one. */
function fitAspect() {
  if (!state.aspect) return;
  const { crop } = state.edits;
  const a = unitAspect();
  const w = Math.min(1, a);
  const h = w / a;
  setCrop({
    x: clamp(crop.x + crop.w / 2 - w / 2, 0, 1 - w), y: clamp(crop.y + crop.h / 2 - h / 2, 0, 1 - h), w, h,
  });
}

function moveBy(start, dx, dy) {
  setCrop({ ...start, x: clamp(start.x + dx, 0, 1 - start.w), y: clamp(start.y + dy, 0, 1 - start.h) });
}

/** Drags one corner; the opposite one stays where it is. */
function resizeBy(start, corner, dx, dy) {
  const left = corner[1] === 'l';
  const top = corner[0] === 't';
  const right = start.x + start.w;
  const bottom = start.y + start.h;
  const maxW = left ? right : 1 - start.x;
  const maxH = top ? bottom : 1 - start.y;
  let w = clamp(start.w + (left ? -dx : dx), Math.min(MIN_SIDE, maxW), maxW);
  let h = clamp(start.h + (top ? -dy : dy), Math.min(MIN_SIDE, maxH), maxH);
  if (state.aspect) {
    const a = unitAspect();
    w = Math.min(Math.max(w, h * a), maxW, maxH * a);
    h = w / a;
  }
  setCrop({ x: left ? right - w : start.x, y: top ? bottom - h : start.y, w, h });
}

$('cropBox').addEventListener('pointerdown', (event) => {
  if (event.button) return;
  const target = $('cropBox');
  const { corner } = event.target.dataset;
  const frame = $('editorCanvas').getBoundingClientRect();
  const start = state.edits.crop;
  const move = (e) => {
    const dx = (e.clientX - event.clientX) / frame.width;
    const dy = (e.clientY - event.clientY) / frame.height;
    if (corner) resizeBy(start, corner, dx, dy); else moveBy(start, dx, dy);
    render();
  };
  target.setPointerCapture(event.pointerId);
  target.addEventListener('pointermove', move);
  target.addEventListener('lostpointercapture', () => target.removeEventListener('pointermove', move), { once: true });
});

$('cropBox').addEventListener('keydown', (event) => {
  const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
  if (!step) return;
  event.preventDefault();
  const [dx, dy] = step.map((v) => v * 0.01);
  if (event.shiftKey) resizeBy(state.edits.crop, 'br', dx, dy); else moveBy(state.edits.crop, dx, dy);
  render();
});

function turn(change) {
  state.edits = change(state.edits);
  render(true);
}
const swapAspect = () => {
  if (state.aspect) state.aspect = ASPECTS.find((a) => Math.abs(a - 1 / state.aspect) < 1e-6) ?? 0;
};
$('rotateRight').addEventListener('click', () => { swapAspect(); turn(rotateRight); });
$('rotateLeft').addEventListener('click', () => { swapAspect(); turn((e) => rotateRight(rotateRight(rotateRight(e)))); });
$('flipX').addEventListener('click', () => turn(flipHorizontal));
$('flipY').addEventListener('click', () => turn(flipVertical));
$('editorReset').addEventListener('click', () => { state.aspect = 0; turn(() => NO_EDITS); });
$('editorClose').addEventListener('click', () => $('editor').close());
$('editorApply').addEventListener('click', () => {
  // Rounding can leave a hair's breadth uncropped.
  const { crop } = state.edits;
  const whole = crop.w > 0.9995 && crop.h > 0.9995;
  const edits = whole ? { ...state.edits, crop: NO_EDITS.crop } : state.edits;
  state.resolve(isEdited(edits) ? edits : null);
  $('editor').close();
});
$('editor').addEventListener('close', () => { state?.resolve(undefined); state = null; });
