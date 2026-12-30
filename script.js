import { lang, setLang, t } from './js/i18n.js';
import { readExif } from './js/metadata.js';

const $ = (id) => document.getElementById(id);
const form = $('settings');
const listEl = $('list');
const icon = (name) => `<svg class="icon" aria-hidden="true"><use href="vendor/icons.svg#${name}"/></svg>`;

const store = {
  get(key) { try { return JSON.parse(localStorage.getItem(`image-compress.${key}`)); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(`image-compress.${key}`, JSON.stringify(value)); } catch { /* private mode */ } },
};

/** @type {{id:number, file:File, state:string, el:HTMLElement, key?:string, result?:object, ownQuality?:number}[]} */
let items = [];
let nextId = 1;

const formatSize = (bytes) => {
  if (bytes < 1000) return `${bytes} B`;
  const [value, unit] = bytes < 1e6 ? [bytes / 1000, 'KB'] : [bytes / 1e6, 'MB'];
  return `${value.toLocaleString(lang, { maximumFractionDigits: value < 100 ? 1 : 0 })} ${unit}`;
};

// --- Settings -----------------------------------------------------------------

const PRESETS = {
  Web: { icon: 'language', mode: 'quality', quality: 60, resizeMode: 'width', width: 2048 },
  Social: { icon: 'share', mode: 'quality', quality: 70, resizeMode: 'width', width: 1200 },
  Seo: { icon: 'search', mode: 'target', targetKB: 100, resizeMode: 'none' },
  Mobile: { icon: 'mobile', mode: 'quality', quality: 60, resizeMode: 'width', width: 1080 },
  Email: { icon: 'mail', mode: 'quality', quality: 80, resizeMode: 'width', width: 600 },
};

function setValues(values) {
  for (const [name, value] of Object.entries(values)) {
    const control = form.elements[name];
    if (!control) continue;
    if (control.type === 'checkbox') control.checked = value;
    else control.value = value;
  }
}

function formValues() {
  const values = Object.fromEntries(new FormData(form));
  for (const box of form.querySelectorAll('[type=checkbox]')) values[box.name] = box.checked;
  return values;
}

function clampInt(value, min, max, fallback) {
  const n = Math.round(Number(value));
  return value !== '' && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

/** What the worker needs. An empty width or height means "not limited". */
function readSettings() {
  const v = formValues();
  return {
    format: v.format,
    mode: v.mode,
    quality: clampInt(v.quality, 1, 100, 80),
    targetKB: clampInt(v.targetKB, 1, 1e6, 100),
    pngColors: Number(v.pngColors),
    keepExif: v.keepExif,
    background: v.background,
    resize: {
      mode: v.resizeMode,
      width: clampInt(v.width, 1, 16384, 0),
      height: clampInt(v.height, 1, 16384, 0),
      percent: clampInt(v.percent, 1, 400, 100),
      fill: v.fill,
      noEnlarge: v.noEnlarge,
    },
  };
}

function settingsFor(item, settings) {
  return item.ownQuality && settings.mode === 'quality' ? { ...settings, quality: item.ownQuality } : settings;
}

const isFresh = (item, settings) => item.key === JSON.stringify(settingsFor(item, settings));

const paintRange = (el) => el.style.setProperty('--value', (el.value - el.min) / (el.max - el.min));

function renderSettings() {
  const { format, mode, resizeMode, quality } = formValues();
  const visible = {
    quality: mode === 'quality' && format !== 'png',
    target: mode === 'target',
    png: format === 'png' || format === 'original',
    width: ['width', 'fit', 'exact'].includes(resizeMode),
    height: ['height', 'fit', 'exact'].includes(resizeMode),
    percent: resizeMode === 'percent',
    exact: resizeMode === 'exact',
    noEnlarge: ['width', 'height', 'fit', 'percent'].includes(resizeMode),
    background: format === 'jpeg',
  };
  for (const el of form.querySelectorAll('[data-show]')) el.hidden = !visible[el.dataset.show];
  $('formatHint').textContent = t(`hint_${format}`);
  $('qualityValue').textContent = quality;
  paintRange($('quality'));
  for (const chip of $('presets').children) {
    const { icon: _, ...values } = PRESETS[chip.dataset.preset];
    const current = formValues();
    chip.ariaPressed = Object.entries(values).every(([k, v]) => String(current[k]) === String(v));
  }
}

form.addEventListener('submit', (event) => event.preventDefault());
form.addEventListener('input', () => {
  renderSettings();
  store.set('settings', formValues());
  renderAll();
});

for (const [name, preset] of Object.entries(PRESETS)) {
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.className = 'chip';
  chip.dataset.preset = name;
  chip.innerHTML = `${icon(preset.icon)}<span data-i18n="preset${name}"></span>`;
  chip.addEventListener('click', () => {
    setValues(preset);
    form.dispatchEvent(new Event('input'));
  });
  $('presets').append(chip);
}

// --- Adding files ---------------------------------------------------------------

const looksLikeImage = (file) =>
  file.type.startsWith('image/') || /\.(jpe?g|png|webp|avif|hei[cf]|gif|bmp|svg|tiff?)$/i.test(file.name);

function addFiles(files) {
  const images = files.filter(looksLikeImage);
  if (images.length < files.length) snackbar(t('notImages', { n: files.length - images.length }));
  for (const file of images) {
    const item = { id: nextId++, file, state: 'new', el: document.createElement('li') };
    item.el.className = 'item';
    item.el.innerHTML = `
      <div class="thumb">${icon('image')}</div>
      <div class="text">
        <p class="name"></p>
        <p class="meta"></p>
      </div>
      <span class="badge"></span>
      <div class="actions">
        <button class="icon-button" type="button" data-action="compare">${icon('compare')}</button>
        <button class="icon-button" type="button" data-action="download">${icon('download')}</button>
        <button class="icon-button" type="button" data-action="remove">${icon('close')}</button>
      </div>
      <div class="progress indeterminate"><i></i></div>`;
    item.el.querySelector('.name').textContent = file.name;
    item.el.addEventListener('click', (event) => {
      const action = event.target.closest('[data-action]')?.dataset.action;
      if (action) actions[action](item);
    });
    items.push(item);
    listEl.append(item.el);
    inspect(item);
  }
  renderAll();
}

// One at a time: decoding many large photos at once can exhaust memory.
let inspecting = Promise.resolve();
function inspect(item) {
  inspecting = inspecting.then(async () => {
    if (!items.includes(item)) return;
    await drawThumb(item, item.file);
    const head = new Uint8Array(await item.file.slice(0, 262144).arrayBuffer());
    item.gps = Boolean(readExif(head)?.gps);
    render(item);
  }).catch(() => {});
}

async function drawThumb(item, blob) {
  try {
    const bitmap = await createImageBitmap(blob, { resizeWidth: 160, resizeQuality: 'medium' });
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext('2d').drawImage(bitmap, 0, 0);
    bitmap.close();
    item.el.querySelector('.thumb').replaceChildren(canvas);
    item.hasThumb = true;
  } catch { /* HEIC and SVG get theirs from the result */ }
}

async function filesFromDrop(transfer) {
  const entries = [...transfer.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  if (!entries.some((e) => e.isDirectory)) return [...transfer.files];
  const files = [];
  const walk = async (entry) => {
    if (entry.isFile) files.push(await new Promise((ok, no) => entry.file(ok, no)));
    else {
      const reader = entry.createReader();
      for (;;) { // returns at most 100 entries per call
        const batch = await new Promise((ok, no) => reader.readEntries(ok, no));
        if (!batch.length) break;
        for (const child of batch) await walk(child);
      }
    }
  };
  for (const entry of entries) await walk(entry);
  return files.filter((f) => !f.name.startsWith('.'));
}

$('imageInput').addEventListener('change', (event) => {
  addFiles([...event.target.files]);
  event.target.value = ''; // so the same file can be chosen again
});
addEventListener('dragover', (event) => {
  event.preventDefault();
  $('dropzone').classList.add('over');
});
addEventListener('dragleave', (event) => {
  if (!event.relatedTarget) $('dropzone').classList.remove('over');
});
addEventListener('drop', async (event) => {
  event.preventDefault();
  $('dropzone').classList.remove('over');
  addFiles(await filesFromDrop(event.dataTransfer));
});
addEventListener('paste', (event) => {
  const files = [...event.clipboardData.files];
  if (files.length) addFiles(files);
});

// --- Compressing ------------------------------------------------------------------

const POOL_SIZE = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
let workers = [];
let run = null; // { queue, total, done }

function call(worker, message, transfer = []) {
  return new Promise((resolve, reject) => {
    worker.onmessage = ({ data }) => resolve(data);
    worker.onerror = (event) => reject(new Error(event.message || 'Worker failed'));
    worker.postMessage(message, transfer);
  });
}

/** Decodes what a worker cannot: SVG, and HEIC outside Safari. */
async function decodeOnPage(item, type) {
  if (type === 'heic') {
    const { heicTo } = await import('./vendor/heic-to.js');
    item.preview ??= await heicTo({ blob: item.file, type: 'image/png' });
    return createImageBitmap(item.preview);
  }
  if (type !== 'svg') return null;
  const img = new Image();
  const url = URL.createObjectURL(new Blob([item.file], { type: 'image/svg+xml' }));
  try {
    img.src = url;
    await img.decode();
    return await createImageBitmap(img, { resizeWidth: img.naturalWidth || 1024, resizeHeight: img.naturalHeight || 1024 });
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function processItem(worker, item, settings) {
  const message = { id: item.id, file: item.file, settings };
  let result = await call(worker, message);
  if (result.status === 'needs-bitmap') {
    const bitmap = await decodeOnPage(item, result.type).catch(() => null);
    if (!bitmap) return { status: 'error' };
    result = await call(worker, { ...message, bitmap }, [bitmap]);
  }
  return result;
}

async function compress(queue) {
  if (run || !queue.length) return;
  const settings = readSettings();
  const current = run = { queue: [...queue], total: queue.length, done: 0 };
  for (const item of queue) item.state = 'queued';
  renderAll();

  const count = Math.min(POOL_SIZE, queue.length);
  while (workers.length < count) workers.push(new Worker('js/worker.js', { type: 'module' }));

  await Promise.all(workers.slice(0, count).map(async (_, slot) => {
    while (run === current && current.queue.length) {
      const item = current.queue.shift();
      if (!items.includes(item)) { current.done++; continue; }
      const own = settingsFor(item, settings);
      item.state = 'working';
      render(item);
      let result;
      try {
        result = await processItem(workers[slot], item, own);
      } catch (error) {
        // A crash (usually out of memory) leaves the worker unusable.
        result = { status: 'error', message: error.message };
        if (run === current) {
          workers[slot].terminate();
          workers[slot] = new Worker('js/worker.js', { type: 'module' });
        }
      }
      if (run !== current) return;
      item.state = result.status;
      item.result = result;
      item.key = JSON.stringify(own);
      current.done++;
      if (!item.hasThumb && result.blob) drawThumb(item, result.blob);
      render(item);
      renderTotals();
    }
  }));
  if (run !== current) return;
  run = null;
  renderAll();
}

function stop() {
  run = null;
  for (const worker of workers) worker.terminate(); // the only way to interrupt WASM
  workers = [];
  for (const item of items) {
    if (item.state === 'queued' || item.state === 'working') item.state = item.result?.status ?? 'new';
  }
  renderAll();
}

$('compressBtn').addEventListener('click', () => {
  if (run) return stop();
  const settings = readSettings();
  compress(items.filter((item) => !isFresh(item, settings)));
});

// --- Downloading ----------------------------------------------------------------------

const EXTENSION = { jpeg: 'jpg', webp: 'webp', avif: 'avif', png: 'png' };

/** Output names for every finished image, unique without regard to case. */
function outputs() {
  const used = new Set();
  return items.filter((item) => item.result?.blob).map((item) => {
    const { result, file } = item;
    const dot = file.name.lastIndexOf('.');
    const name = dot > 0 ? file.name.slice(0, dot) : file.name;
    const sourceExt = dot > 0 ? file.name.slice(dot + 1) : 'img';
    const vars = { name, w: result.width ?? '', h: result.height ?? '', n: items.indexOf(item) + 1 };
    const stem = form.elements.rename.value
      .replace(/\{(name|w|h|n)\}/g, (_, key) => vars[key])
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim() || name;
    const ext = EXTENSION[result.format] ?? sourceExt;
    let full = `${stem}.${ext}`;
    for (let i = 2; used.has(full.toLowerCase()); i++) full = `${stem} (${i}).${ext}`;
    used.add(full.toLowerCase());
    return { item, name: full, blob: result.blob };
  });
}

function save(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

$('zipBtn').addEventListener('click', async () => {
  $('zipBtn').disabled = true;
  try {
    const { zipSync } = await import('./vendor/fflate.js');
    const entries = {};
    for (const { name, blob } of outputs()) entries[name] = new Uint8Array(await blob.arrayBuffer());
    save(new Blob([zipSync(entries, { level: 0 })], { type: 'application/zip' }), 'compressed_images.zip');
  } catch (error) {
    snackbar(t('failedOther', { message: error.message }));
  }
  $('zipBtn').disabled = false;
});

const actions = {
  compare: openCompare,
  download(item) {
    const { blob, name } = outputs().find((o) => o.item === item);
    save(blob, name);
  },
  remove(item) {
    items = items.filter((other) => other !== item);
    item.el.remove();
    renderAll();
  },
};

$('clearBtn').addEventListener('click', () => {
  if (run) stop();
  items = [];
  listEl.replaceChildren();
  renderAll();
});

// --- Before/after dialog -----------------------------------------------------------------

const compare = { dialog: $('compare'), item: null, urls: [], actual: false };

function openCompare(item) {
  closeUrls();
  compare.item = item;
  const { result, file } = item;
  compare.urls = [item.preview ?? file, result.blob].map((blob) => URL.createObjectURL(blob));
  [$('imgBefore').src, $('imgAfter').src] = compare.urls;
  $('stageCanvas').style.setProperty('--w', result.width);
  $('stageCanvas').style.setProperty('--h', result.height);
  $('imgBefore').style.objectFit = JSON.parse(item.key).resize.fill === 'crop' ? 'cover' : 'fill';
  $('compareTitle').textContent = file.name;
  $('labelBefore').textContent = `${t('before')}: ${formatSize(file.size)}, ${result.srcWidth} × ${result.srcHeight}`;
  $('labelAfter').textContent = `${t('after')}: ${formatSize(result.blob.size)}, ${result.width} × ${result.height}`;
  $('ownQualityRow').hidden = formValues().mode !== 'quality' || result.format === 'png';
  $('ownQuality').value = item.ownQuality ?? readSettings().quality;
  $('ownQualityApply').disabled = Boolean(run);
  paintOwnQuality();
  setPos(50);
  setZoom(false);
  if (!compare.dialog.open) compare.dialog.showModal();
}

function closeUrls() {
  for (const url of compare.urls) URL.revokeObjectURL(url);
  compare.urls = [];
}

function setPos(value) {
  $('comparePos').value = value;
  paintRange($('comparePos'));
  $('stageCanvas').style.setProperty('--pos', `${value}%`);
}

function setZoom(actual) {
  compare.actual = actual;
  $('stage').classList.toggle('actual', actual);
  $('compareZoom').textContent = t(actual ? 'zoomFit' : 'zoomActual');
  if (actual) $('stage').scrollTo(
    ($('stage').scrollWidth - $('stage').clientWidth) / 2, ($('stage').scrollHeight - $('stage').clientHeight) / 2);
}

function paintOwnQuality() {
  $('ownQualityValue').textContent = $('ownQuality').value;
  paintRange($('ownQuality'));
}

$('comparePos').addEventListener('input', (event) => setPos(event.target.value));
$('ownQuality').addEventListener('input', paintOwnQuality);
$('compareZoom').addEventListener('click', () => setZoom(!compare.actual));
$('compareClose').addEventListener('click', () => compare.dialog.close());
compare.dialog.addEventListener('close', () => { closeUrls(); compare.item = null; });
$('ownQualityApply').addEventListener('click', async () => {
  const { item } = compare;
  item.ownQuality = Number($('ownQuality').value);
  $('ownQualityApply').disabled = true;
  await compress([item]);
  if (compare.item === item && item.state === 'done') openCompare(item);
});

// A mouse drags the divider; touch does too, unless the image is scrollable.
$('stage').addEventListener('pointerdown', (event) => {
  if (event.button || (compare.actual && event.pointerType === 'touch')) return;
  const box = $('stageCanvas').getBoundingClientRect();
  const move = (e) => setPos(Math.min(100, Math.max(0, ((e.clientX - box.left) / box.width) * 100)));
  $('stage').setPointerCapture(event.pointerId);
  move(event);
  $('stage').addEventListener('pointermove', move);
  $('stage').addEventListener('lostpointercapture', () => $('stage').removeEventListener('pointermove', move), { once: true });
});

// --- Rendering ------------------------------------------------------------------------------

function render(item, settings = readSettings()) {
  const { el, file, state, result } = item;
  const finished = Boolean(result?.blob);
  const compared = finished && result.status === 'done';
  const stale = finished && state !== 'working' && state !== 'queued' && !isFresh(item, settings);
  el.classList.toggle('working', state === 'working');
  el.classList.toggle('error', state === 'error');

  const parts = [];
  if (state === 'error') parts.push(result.message ? t('failedOther', { message: result.message }) : t('failed'));
  else if (compared) {
    parts.push(`${formatSize(file.size)} → ${formatSize(result.blob.size)}`, `${result.width} × ${result.height}`,
      EXTENSION[result.format].toUpperCase() + (result.quality && !result.kept ? ` ${result.quality}` : ''));
    if (result.missed) parts.push(t('missed'));
    if (result.kept) parts.push(t('kept'));
  } else {
    parts.push(formatSize(file.size));
    if (state === 'animated') parts.push(t('animated'));
  }
  if (state === 'working') parts.push(t('working'));
  if (stale) parts.push(t('outdated'));
  if (item.gps) {
    const kept = !compared || (JSON.parse(item.key).keepExif && result.format === 'jpeg');
    parts.push(t(kept ? 'gps' : 'gpsRemoved'));
  }
  el.querySelector('.meta').textContent = parts.join(' · ');

  const badge = el.querySelector('.badge');
  const change = compared ? Math.round((result.blob.size / file.size - 1) * 100) : 0;
  badge.hidden = !compared;
  badge.textContent = `${change > 0 ? '+' : change < 0 ? '−' : ''}${Math.abs(change)}%`;
  badge.classList.toggle('worse', change > 0);

  for (const button of el.querySelectorAll('[data-action]')) {
    const { action } = button.dataset;
    button.ariaLabel = `${t(action)}: ${file.name}`;
    button.title = t(action);
    button.hidden = (action === 'compare' && !compared) || (action === 'download' && !finished);
  }
}

function renderTotals(settings = readSettings()) {
  const n = items.length;
  const done = items.filter((item) => item.result?.blob);
  const sum = (list, size) => list.reduce((total, item) => total + size(item), 0);
  const before = sum(done, (i) => i.file.size);
  const after = sum(done, (i) => i.result.blob.size);
  $('listHeader').hidden = $('actionBar').hidden = !n;
  const p = before ? Math.round((1 - after / before) * 100) : 0;
  $('summary').textContent = done.length
    ? t(p < 0 ? 'grew' : 'saved', { before: formatSize(before), after: formatSize(after), p: Math.abs(p) })
    : t('images', { n, size: formatSize(sum(items, (i) => i.file.size)) });

  const pending = items.filter((item) => !isFresh(item, settings)).length;
  const percent = run ? (run.done / run.total) * 100 : 0;
  $('progress').hidden = !run;
  $('progress').ariaValueNow = Math.round(percent);
  $('progress').firstElementChild.style.width = `${percent}%`;
  $('progressText').textContent = run ? t('progress', { done: run.done, n: run.total }) : '';
  $('zipBtn').hidden = Boolean(run) || !done.length;
  $('compressBtn').disabled = !run && !pending;
  $('compressBtn').querySelector('use').setAttribute('href',
    `vendor/icons.svg#${run ? 'stop_circle' : pending ? 'bolt' : 'check'}`);
  $('compressBtn').querySelector('span').textContent =
    run ? t('stop') : pending ? t('compress', { n: pending }) : t('upToDate');
}

function renderAll() {
  const settings = readSettings();
  for (const item of items) render(item, settings);
  renderTotals(settings);
}

let snackbarTimer;
function snackbar(text) {
  $('snackbar').textContent = text;
  $('snackbar').classList.add('open');
  clearTimeout(snackbarTimer);
  snackbarTimer = setTimeout(() => $('snackbar').classList.remove('open'), 5000);
}

// --- Theme, language, start --------------------------------------------------------------------

const systemDark = matchMedia('(prefers-color-scheme: dark)');
const isDark = () => (store.get('theme') ?? (systemDark.matches ? 'dark' : 'light')) === 'dark';

function renderTheme() {
  document.documentElement.style.colorScheme = store.get('theme') ?? '';
  $('themeBtn').innerHTML = icon(isDark() ? 'light_mode' : 'dark_mode');
  $('themeBtn').ariaLabel = $('themeBtn').title = t(isDark() ? 'themeLight' : 'themeDark');
}

function applyLang(next) {
  setLang(next);
  $('langBtn').innerHTML = `${icon('translate')}<span lang="${lang === 'vi' ? 'en' : 'vi'}">${lang === 'vi' ? 'English' : 'Tiếng Việt'}</span>`;
  renderTheme();
  renderSettings();
  renderAll();
}

$('themeBtn').addEventListener('click', () => { store.set('theme', isDark() ? 'light' : 'dark'); renderTheme(); });
systemDark.addEventListener('change', renderTheme);
$('langBtn').addEventListener('click', () => {
  applyLang(lang === 'vi' ? 'en' : 'vi');
  store.set('lang', lang);
});
addEventListener('beforeunload', (event) => { if (run) event.preventDefault(); });

setValues(store.get('settings') ?? {});
applyLang(store.get('lang') ?? navigator.language.slice(0, 2));

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
