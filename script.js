import { editImage } from './js/editor.js';
import { drawEdited, editedSize } from './js/geometry.js';
import { lang, setLang, t } from './js/i18n.js';
import { readExif, sniff } from './js/metadata.js';

const $ = (id) => document.getElementById(id);
const form = $('settings');
const listEl = $('list');
const icon = (name) => `<svg class="icon" aria-hidden="true"><use href="vendor/icons.svg#${name}"/></svg>`;

const store = {
  get(key) { try { return JSON.parse(localStorage.getItem(`image-compress.${key}`)); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(`image-compress.${key}`, JSON.stringify(value)); } catch { /* private mode */ } },
};

// Storage can hold anything: an older version's data, or damage.
const savedObject = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});
const savedPresets = () => [store.get('presets')].flat().filter((p) => typeof p?.name === 'string')
  .map(({ name, values }) => ({ name, values: savedObject(values) }));

/** @type {{file:File, state:string, el:HTMLElement, key?:string, result?:object, ownQuality?:number, edits?:object, preview?:Blob}[]} */
let items = [];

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
    // A saved choice that no longer exists would leave nothing selected.
    if (control.value === '' && control.options) control.selectedIndex = 0;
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

const parseWidths = (text) =>
  (text.match(/\d+/g) ?? []).map((n) => clampInt(n, 1, 16384, 0)).slice(0, 10);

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
      widths: v.resizeMode === 'multi' ? parseWidths(v.widths) : [],
    },
    animated: v.animated,
    watermark: v.markType === 'none' ? { type: 'none' } : {
      type: v.markType,
      text: v.markText,
      color: v.markColor,
      position: v.markPosition,
      size: Number(v.markSize),
      opacity: Number(v.markOpacity),
      logoId: logo.id,
    },
  };
}

function settingsFor(item, settings) {
  const own = item.ownQuality && settings.mode === 'quality' ? { quality: item.ownQuality } : {};
  return { ...settings, ...own, edits: item.edits ?? null };
}

const isFresh = (item, settings) => item.key === JSON.stringify(settingsFor(item, settings));

const paintRange = (el) => el.style.setProperty('--value', (el.value - el.min) / (el.max - el.min));

function renderSettings() {
  const { format, mode, resizeMode, quality, markType } = formValues();
  const visible = {
    quality: mode === 'quality' && format !== 'png',
    target: mode === 'target',
    png: ['png', 'original', 'auto'].includes(format),
    width: ['width', 'fit', 'exact'].includes(resizeMode),
    height: ['height', 'fit', 'exact'].includes(resizeMode),
    percent: resizeMode === 'percent',
    exact: resizeMode === 'exact',
    noEnlarge: ['width', 'height', 'fit', 'percent'].includes(resizeMode),
    multi: resizeMode === 'multi',
    background: format === 'jpeg',
    mark: markType !== 'none',
    markText: markType === 'text',
    markLogo: markType === 'logo',
  };
  for (const el of form.querySelectorAll('[data-show]')) el.hidden = !visible[el.dataset.show];
  $('formatHint').textContent = t(`hint_${format}`);
  $('qualityValue').textContent = quality;
  paintRange($('quality'));
  for (const name of ['markSize', 'markOpacity']) {
    const range = form.elements[name];
    paintRange(range);
    range.nextElementSibling.textContent = `${range.value}%`;
  }
  const current = formValues();
  for (const chip of $('presets').querySelectorAll('[aria-pressed]')) {
    chip.ariaPressed = Object.entries(chip.preset).every(([k, v]) => String(current[k]) === String(v));
  }
}

form.addEventListener('submit', (event) => event.preventDefault());
form.addEventListener('input', () => {
  renderSettings();
  store.set('settings', formValues());
  renderAll();
});

function presetChip(label, iconName, values) {
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.className = 'chip';
  chip.innerHTML = `${iconName ? icon(iconName) : ''}<span></span>`;
  chip.querySelector('span').textContent = label;
  chip.preset = values;
  chip.ariaPressed = false;
  chip.addEventListener('click', () => {
    setValues(values);
    form.dispatchEvent(new Event('input'));
  });
  return chip;
}

/** Built-in presets, the user's own, and the button that saves a new one. */
function renderPresets() {
  const builtIn = Object.entries(PRESETS).map(([name, { icon: iconName, ...values }]) =>
    presetChip(t(`preset${name}`), iconName, values));
  const own = savedPresets().map(({ name, values }) => {
    const group = document.createElement('span');
    group.className = 'chip-group';
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'icon-button';
    remove.innerHTML = icon('close');
    remove.ariaLabel = remove.title = t('deletePreset', { name });
    remove.addEventListener('click', () => {
      store.set('presets', savedPresets().filter((p) => p.name !== name));
      snackbar(t('presetDeleted', { name }));
      renderPresets();
    });
    group.append(presetChip(name, '', values), remove);
    return group;
  });
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'chip';
  add.innerHTML = `${icon('bookmark_add')}<span></span>`;
  add.querySelector('span').textContent = t('savePreset');
  add.addEventListener('click', () => {
    $('presetName').value = '';
    $('presetDialog').returnValue = '';
    $('presetDialog').showModal();
  });
  $('presets').replaceChildren(...builtIn, ...own, add);
  renderSettings();
}

$('presetDialog').addEventListener('close', () => {
  const name = $('presetName').value.trim();
  if ($('presetDialog').returnValue !== 'save' || !name) return;
  const others = savedPresets().filter((p) => p.name !== name);
  store.set('presets', [...others, { name, values: formValues() }]);
  renderPresets();
});

// --- Watermark logo ---------------------------------------------------------------

const logo = { id: 0, blob: null };

$('logoBtn').addEventListener('click', () => $('logoInput').click());
$('logoInput').addEventListener('change', async (event) => {
  const [file] = event.target.files;
  event.target.value = '';
  if (!file) return;
  try {
    // Through an <img>, so that SVG logos work; workers cannot read those.
    const img = await loadImage(file);
    const [w, h] = [img.naturalWidth || 512, img.naturalHeight || 512];
    const k = Math.min(1, 1600 / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * k));
    canvas.height = Math.max(1, Math.round(h * k));
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    logo.blob = await new Promise((resolve) => canvas.toBlob(resolve));
    logo.id++;
    URL.revokeObjectURL($('logoPreview').src);
    $('logoPreview').src = URL.createObjectURL(logo.blob);
    $('logoPreview').hidden = false;
    renderAll();
  } catch {
    snackbar(t('logoFailed'));
  }
});

// --- Adding files ---------------------------------------------------------------

const looksLikeImage = (file) =>
  file.type.startsWith('image/') || /\.(jpe?g|png|webp|avif|hei[cf]|gif|bmp|svg|jxl|tiff?)$/i.test(file.name);

function addFiles(files) {
  const images = files.filter(looksLikeImage);
  if (images.length < files.length) snackbar(t('notImages', { n: files.length - images.length }));
  for (const file of images) {
    const item = { file, state: 'new', el: document.createElement('li') };
    item.el.className = 'item';
    item.el.innerHTML = `
      <div class="thumb">${icon('image')}</div>
      <div class="text">
        <p class="name"></p>
        <p class="meta"></p>
      </div>
      <span class="badge"></span>
      <div class="actions">
        <button class="icon-button" type="button" data-action="edit">${icon('crop_rotate')}</button>
        <button class="icon-button" type="button" data-action="copyHtml">${icon('code')}</button>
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

async function loadImage(blob) {
  const img = new Image();
  const url = URL.createObjectURL(blob);
  try {
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url); // the image is already in memory
  }
}

/** A blob that an <img> can show: the file itself, or a PNG copy of HEIC and JPEG XL. */
async function viewable(blob) {
  try {
    await loadImage(blob);
    return blob;
  } catch {
    const type = sniff(new Uint8Array(await blob.slice(0, 4096).arrayBuffer()));
    if (type === 'heic') {
      const { heicTo } = await import('./vendor/heic-to.js');
      return heicTo({ blob, type: 'image/png' });
    }
    if (type === 'jxl') {
      const worker = newWorker();
      const { blob: png } = await call(worker, { preview: blob }).finally(() => worker.terminate());
      if (png) return png;
    }
    throw new Error(t('failed'));
  }
}

const sourceView = async (item) => (item.preview ??= await viewable(item.file));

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
  } catch { /* HEIC, SVG and JPEG XL get theirs from the result */ }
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
const newWorker = () => new Worker('js/worker.js', { type: 'module' });
let workers = [];
let run = null; // { queue, total, done }

function call(worker, message, transfer = []) {
  return new Promise((resolve, reject) => {
    worker.onmessage = ({ data }) => { worker.answered = true; resolve(data); };
    worker.onerror = (event) => { event.preventDefault(); reject(new Error(event.message || 'Worker failed')); };
    worker.postMessage(message, transfer);
  });
}

/** Decodes what a worker cannot: SVG, and HEIC outside Safari. */
async function decodeOnPage(item, type) {
  if (type === 'heic') return createImageBitmap(await sourceView(item));
  if (type !== 'svg') return null;
  const img = await loadImage(new Blob([item.file], { type: 'image/svg+xml' }));
  return createImageBitmap(img, { resizeWidth: img.naturalWidth || 1024, resizeHeight: img.naturalHeight || 1024 });
}

async function processItem(worker, item, settings, threads) {
  const message = { file: item.file, settings, logo: settings.watermark.type === 'logo' ? logo.blob : null, threads };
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
  // With fewer images than cores to feed, one image may use several threads.
  const spare = queue.length < POOL_SIZE || queue.length === 1;
  while (workers.length < count) workers.push(newWorker());

  await Promise.all(workers.slice(0, count).map(async (_, slot) => {
    while (run === current && current.queue.length) {
      const item = current.queue.shift();
      if (!items.includes(item)) { current.done++; continue; }
      const own = settingsFor(item, settings);
      item.state = 'working';
      render(item);
      let result;
      for (let attempt = 1; !result; attempt++) {
        const worker = workers[slot];
        try {
          result = await processItem(worker, item, own, spare);
        } catch (error) {
          if (run !== current) return;
          // A crash (usually out of memory) leaves the worker unusable.
          worker.terminate();
          // Safari sometimes fails to load a worker right after others were stopped.
          if (worker.answered || attempt === 5) result = { status: 'error', message: error.message };
          else await new Promise((resolve) => setTimeout(resolve, 200 * attempt));
          if (run !== current) return;
          // Made only now: a load error before it is given work would go unnoticed.
          workers[slot] = newWorker();
        }
        if (run !== current) return;
      }
      if (run !== current) return;
      item.state = result.status;
      item.result = result;
      item.key = JSON.stringify(own);
      current.done++;
      if (!item.hasThumb && result.blob) drawThumb(item, item.preview ?? result.blob);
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

const EXTENSION = { jpeg: 'jpg', webp: 'webp', avif: 'avif', png: 'png', jxl: 'jxl', svg: 'svg' };

/** Files to save for every finished image. Names are unique without regard to case. */
function outputs() {
  const used = new Set();
  const pattern = form.elements.rename.value;
  return items.filter((item) => item.result?.blob).map((item) => {
    const { result, file } = item;
    const dot = file.name.lastIndexOf('.');
    const name = dot > 0 ? file.name.slice(0, dot) : file.name;
    const sourceExt = dot > 0 ? file.name.slice(dot + 1) : 'img';
    const files = [result, ...(result.variants ?? [])].map((part) => {
      const vars = { name, w: part.width ?? '', h: part.height ?? '', n: items.indexOf(item) + 1 };
      let stem = pattern
        .replace(/\{(name|w|h|n)\}/g, (_, key) => vars[key])
        .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim() || name;
      if (result.variants && !pattern.includes('{w}')) stem += `-${part.width}w`;
      const ext = EXTENSION[result.format] ?? sourceExt;
      let full = `${stem}.${ext}`;
      for (let i = 2; used.has(full.toLowerCase()); i++) full = `${stem} (${i}).${ext}`;
      used.add(full.toLowerCase());
      return { name: full, blob: part.blob, width: part.width, height: part.height };
    });
    return { item, files };
  });
}

/** An <img> tag offering every width of one image. */
function srcsetHtml(files) {
  const url = (f) => encodeURIComponent(f.name).replace(/'/g, '%27');
  const [largest] = files;
  const srcset = [...files].reverse().map((f) => `${url(f)} ${f.width}w`).join(', ');
  return `<img src="${url(largest)}" srcset="${srcset}" sizes="100vw" width="${largest.width}" height="${largest.height}" alt="">`;
}

/** Everything to export: the images, and one HTML file if there are srcsets. */
function exportFiles(done = outputs()) {
  const files = done.flatMap((o) => o.files);
  const sets = done.filter((o) => o.item.result.variants);
  if (sets.length) {
    const html = sets.map((o) => srcsetHtml(o.files)).join('\n');
    files.push({ name: 'srcset.html', blob: new Blob([`<!DOCTYPE html>\n<meta charset="utf-8">\n${html}\n`], { type: 'text/html' }) });
  }
  return files;
}

async function saveZip(files, name) {
  const { zipSync } = await import('./vendor/fflate.js');
  const entries = {};
  for (const file of files) entries[file.name] = new Uint8Array(await file.blob.arrayBuffer());
  save(new Blob([zipSync(entries, { level: 0 })], { type: 'application/zip' }), name);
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
    await saveZip(exportFiles(), 'compressed_images.zip');
  } catch (error) {
    snackbar(t('failedOther', { message: error.message }));
  }
  $('zipBtn').disabled = false;
});

// Chrome and Edge only; the button stays hidden elsewhere.
$('folderBtn').addEventListener('click', async () => {
  let folder;
  try { folder = await showDirectoryPicker({ mode: 'readwrite' }); } catch { return; } // cancelled
  try {
    const taken = new Set();
    for await (const name of folder.keys()) taken.add(name.toLowerCase());
    const files = exportFiles();
    for (const { name, blob } of files) {
      // Never overwrite: this may well be the folder with the originals.
      const [, stem, ext] = name.match(/^(.*)(\.[^.]+)$/);
      let free = name;
      for (let i = 2; taken.has(free.toLowerCase()); i++) free = `${stem} (${i})${ext}`;
      taken.add(free.toLowerCase());
      const stream = await (await folder.getFileHandle(free, { create: true })).createWritable();
      await stream.write(blob);
      await stream.close();
    }
    snackbar(t('savedFolder', { n: files.length, folder: folder.name }));
  } catch (error) {
    snackbar(t('failedOther', { message: error.message }));
  }
});

const actions = {
  async edit(item) {
    try {
      const image = await loadImage(await sourceView(item));
      const edits = await editImage(image, item.edits);
      if (edits === undefined) return;
      item.edits = edits;
      render(item);
      renderTotals();
    } catch {
      snackbar(t('failed'));
    }
  },
  async copyHtml(item) {
    try {
      await navigator.clipboard.writeText(srcsetHtml(outputs().find((o) => o.item === item).files));
      snackbar(t('copied'));
    } catch {
      snackbar(t('copyFailed'));
    }
  },
  compare: openCompare,
  download(item) {
    const output = outputs().find((o) => o.item === item);
    if (output.files.length > 1) saveZip(exportFiles([output]), `${item.file.name}.zip`);
    else save(output.files[0].blob, output.files[0].name);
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

/** The original with the same crop and rotation as the result, so that both line up. */
async function beforeView(item, edits) {
  const blob = await sourceView(item);
  if (!edits) return blob;
  const img = await loadImage(blob);
  const [w, h] = [img.naturalWidth, img.naturalHeight];
  const size = editedSize(w, h, edits);
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  drawEdited(canvas.getContext('2d'), img, w, h, edits, size.x, size.y);
  return new Promise((resolve) => canvas.toBlob(resolve));
}

async function openCompare(item) {
  const { result, file } = item;
  const used = JSON.parse(item.key);
  let views;
  try {
    views = await Promise.all([beforeView(item, used.edits), viewable(result.blob)]);
  } catch {
    snackbar(t('failed'));
    return;
  }
  closeUrls();
  compare.item = item;
  compare.urls = views.map((blob) => URL.createObjectURL(blob));
  [$('imgBefore').src, $('imgAfter').src] = compare.urls;
  $('stageCanvas').style.setProperty('--w', result.width);
  $('stageCanvas').style.setProperty('--h', result.height);
  $('imgBefore').style.objectFit = used.resize.fill === 'crop' ? 'cover' : 'fill';
  $('compareTitle').textContent = file.name;
  $('labelBefore').textContent = `${t('before')}: ${formatSize(file.size)}, ${result.srcWidth} × ${result.srcHeight}`;
  $('labelAfter').textContent = `${t('after')}: ${formatSize(result.blob.size)}, ${result.width} × ${result.height}`;
  $('ownQualityRow').hidden = formValues().mode !== 'quality' || ['png', 'svg'].includes(result.format);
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
    if (result.animation) parts.push(t('animation'));
    if (result.variants?.length) parts.push(t('moreSizes', { n: result.variants.length }));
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
    button.hidden = (action === 'compare' && !compared) || (action === 'download' && !finished)
      || (action === 'copyHtml' && !result?.variants) || (action === 'edit' && state === 'error');
    button.disabled = action === 'edit' && (state === 'working' || state === 'queued');
    if (action === 'edit') button.classList.toggle('selected', Boolean(item.edits));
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
  $('folderBtn').hidden = $('zipBtn').hidden || !('showDirectoryPicker' in window);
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
const savedTheme = () => [store.get('theme')].find((v) => v === 'dark' || v === 'light');
const isDark = () => (savedTheme() ?? (systemDark.matches ? 'dark' : 'light')) === 'dark';

function renderTheme() {
  document.documentElement.style.colorScheme = savedTheme() ?? '';
  $('themeBtn').innerHTML = icon(isDark() ? 'light_mode' : 'dark_mode');
  $('themeBtn').ariaLabel = $('themeBtn').title = t(isDark() ? 'themeLight' : 'themeDark');
}

function applyLang(next) {
  setLang(next);
  $('langBtn').innerHTML = `${icon('translate')}<span lang="${lang === 'vi' ? 'en' : 'vi'}">${lang === 'vi' ? 'English' : 'Tiếng Việt'}</span>`;
  renderTheme();
  renderPresets();
  renderAll();
}

$('themeBtn').addEventListener('click', () => { store.set('theme', isDark() ? 'light' : 'dark'); renderTheme(); });
systemDark.addEventListener('change', renderTheme);
$('langBtn').addEventListener('click', () => {
  applyLang(lang === 'vi' ? 'en' : 'vi');
  store.set('lang', lang);
});
addEventListener('beforeunload', (event) => { if (run) event.preventDefault(); });

setValues(savedObject(store.get('settings')));
applyLang(store.get('lang') ?? navigator.language.slice(0, 2));

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
