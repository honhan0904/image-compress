// Runs the real page in Chromium: npx playwright install chromium
// (or set CHROMIUM_PATH to a browser you already have)
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { after, before, test } from 'node:test';
import * as playwright from 'playwright';

const root = new URL('..', import.meta.url).pathname;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };
let server;
let browser;
let page;
const problems = [];
const engine = process.env.BROWSER || 'chromium';

before(async () => {
  server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    try {
      const body = await readFile(join(root, path === '/' ? 'index.html' : path));
      res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? (path === '/' ? 'text/html' : 'application/octet-stream') }).end(body);
    } catch { res.writeHead(404).end(); }
  }).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  browser = await playwright[engine].launch({ executablePath: process.env.CHROMIUM_PATH });
  page = await browser.newPage({ locale: 'en-US' });
  page.on('pageerror', (e) => {
    // WebKit reports this for a worker stopped while it loads; the page tries again by itself.
    if (engine === 'webkit' && e.message === 'Importing a module script failed.') return;
    problems.push(e.message);
  });
  await page.goto(`http://localhost:${server.address().port}/`);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForTimeout(500);
  await page.reload(); // now with the headers from sw.js
});
after(async () => { await browser?.close(); server?.close(); });

/** Adds a drawn photo-like image, compresses with the settings, returns the list text. */
async function compress(settings, { type = 'image/jpeg', file } = {}) {
  await page.evaluate(async ([values, mime, given]) => {
    document.getElementById('clearBtn').click();
    const form = document.getElementById('settings');
    const base = { format: 'original', mode: 'quality', quality: 70, resizeMode: 'none', markType: 'none', animated: 'webp' };
    for (const [k, v] of Object.entries({ ...base, ...values })) form.elements[k].value = v;
    form.dispatchEvent(new Event('input'));
    let input;
    if (given) input = new File([Uint8Array.from(given.bytes)], given.name, { type: given.type });
    else {
      const canvas = new OffscreenCanvas(1200, 800);
      const ctx = canvas.getContext('2d');
      const image = ctx.createImageData(1200, 800);
      for (let i = 0; i < image.data.length; i += 4) {
        const x = (i / 4) % 1200;
        const y = Math.floor(i / 4800);
        image.data.set([128 + 90 * Math.sin(x / 9) + (i * 7919 % 23), y / 4, 128 + 90 * Math.cos((x + y) / 31), 255], i);
      }
      ctx.putImageData(image, 0, 0);
      input = new File([await canvas.convertToBlob({ type: mime, quality: 0.95 })], 'photo', { type: mime });
    }
    const transfer = new DataTransfer();
    transfer.items.add(input);
    const picker = document.getElementById('imageInput');
    picker.files = transfer.files;
    picker.dispatchEvent(new Event('change'));
  }, [settings, type, file]);
  await page.click('#compressBtn');
  await page.waitForSelector('#compressBtn:disabled', { timeout: 60000 });
  return page.innerText('.item .meta');
}

test('threads are available after the first visit', async () => {
  assert.equal(await page.evaluate(() => crossOriginIsolated), true);
});

for (const [format, label] of [['jpeg', 'JPG'], ['webp', 'WEBP'], ['avif', 'AVIF'], ['png', 'PNG'], ['jxl', 'JXL'], ['auto', '(AVIF|WEBP)']]) {
  test(`encodes ${format}`, async () => {
    assert.match(await compress({ format }), new RegExp(`→ .* · 1200 × 800 · ${label}`));
  });
}

test('target size is respected', async () => {
  const text = await compress({ format: 'webp', mode: 'target', targetKB: 20 });
  assert.ok(parseFloat(text.match(/→ ([\d.]+) KB/)[1]) <= 20, text);
});

test('srcset makes several widths', async () => {
  assert.match(await compress({ format: 'webp', resizeMode: 'multi', widths: '300, 600, 9000' }), /600 × 400 .*\+1 smaller size/);
});

test('watermark is drawn', async () => {
  const plain = await compress({ format: 'webp' });
  assert.notEqual(await compress({ format: 'webp', markType: 'text', markText: 'Test', markSize: 60 }), plain);
});

test('SVG stays a vector', async () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><!-- comment --><rect width="40" height="30" fill="#ff0000"/></svg>';
  assert.match(await compress({}, { file: { bytes: [...Buffer.from(svg)], name: 'a.svg', type: 'image/svg+xml' } }), /40 × 30 · SVG/);
});

test('unreadable file is reported', async () => {
  assert.match(await compress({}, { file: { bytes: [1, 2, 3], name: 'a.jpg', type: 'image/jpeg' } }), /cannot read/);
});

/** Adds files made in the page and compresses them. Returns every list line. */
async function compressAll(settings, make) {
  await page.evaluate(async ([values, source]) => {
    document.getElementById('clearBtn').click();
    const form = document.getElementById('settings');
    const base = { format: 'original', mode: 'quality', quality: 70, resizeMode: 'none', markType: 'none', animated: 'webp', pngColors: 256, rename: '{name}' };
    for (const [k, v] of Object.entries({ ...base, ...values })) form.elements[k].value = v;
    form.dispatchEvent(new Event('input'));
    const paint = async (w, h, type, name, alpha = 1) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
      const ctx = canvas.getContext('2d');
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, `rgb(255 0 0 / ${alpha})`);
      g.addColorStop(1, `rgb(0 0 255 / ${alpha})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      const blob = await new Promise((ok) => canvas.toBlob(ok, type, 0.9));
      return new File([blob], name, { type });
    };
    const transfer = new DataTransfer();
    for (const f of await (new Function('paint', `return (${source})(paint)`))(paint)) transfer.items.add(f);
    const picker = document.getElementById('imageInput');
    picker.files = transfer.files;
    picker.dispatchEvent(new Event('change'));
  }, [settings, make.toString()]);
  await page.click('#compressBtn');
  await page.waitForSelector('#compressBtn:disabled', { timeout: 90000 });
  return page.locator('.item .meta').allTextContents();
}

test('broken, empty and tiny files do not stop the others', async () => {
  const lines = await compressAll({}, async (paint) => {
    const good = await paint(300, 200, 'image/jpeg', 'good.jpg');
    return [new File([], 'empty.jpg', { type: 'image/jpeg' }), new File([await good.slice(0, 200)], 'cut.jpg', { type: 'image/jpeg' }),
      new File(['<svg'], 'bad.svg', { type: 'image/svg+xml' }), await paint(1, 1, 'image/png', 'dot.png'), await paint(4000, 1, 'image/png', 'line.png'),
      new File([await paint(20, 20, 'image/png', 'x')], 'really-a-png.jpg', { type: 'image/jpeg' }), good];
  });
  assert.equal(lines.length, 7);
  assert.match(lines[0], /cannot read/);
  assert.match(lines[2], /cannot read|process/);
  assert.match(lines[3], /1 × 1 · PNG/);
  assert.match(lines[4], /4000 × 1 · PNG/);
  assert.match(lines[5], /20 × 20 · PNG/);
  assert.match(lines[6], /300 × 200 · JPG/);
});

test('noise as lossless PNG is complete', async () => {
  const [line] = await compressAll({ format: 'png', pngColors: 0 }, async () => {
    const image = new ImageData(20, 900);
    for (let i = 0; i < image.data.length; i++) image.data[i] = i % 4 === 3 ? 255 : Math.random() * 256;
    const canvas = Object.assign(document.createElement('canvas'), { width: 20, height: 900 });
    canvas.getContext('2d').putImageData(image, 0, 0);
    return [new File([await new Promise((ok) => canvas.toBlob(ok, 'image/bmp'))], 'a.gif')];
  });
  assert.match(line, /20 × 900 · PNG/);
});

test('small sizes in every format and every way of resizing', async () => {
  for (const format of ['jpeg', 'webp', 'avif', 'png', 'jxl', 'auto']) {
    for (const extra of [{}, { resizeMode: 'width', width: 7 }, { resizeMode: 'height', height: 3 }, { resizeMode: 'percent', percent: 1 },
      { resizeMode: 'exact', width: 33, height: 17 }, { resizeMode: 'fit', width: '', height: '' }, { resizeMode: 'multi', widths: 'x' }, { mode: 'target', targetKB: 1 }]) {
      const lines = await compressAll({ format, ...extra }, async (paint) => [await paint(1, 1, 'image/png', 'a.png'), await paint(65, 31, 'image/png', 'b.png', 0.5)]);
      for (const line of lines) assert.match(line, / × \d+ · /, `${format} ${JSON.stringify(extra)}: ${line}`);
    }
  }
});

test('same names, unsafe names: every file is in the ZIP', async () => {
  await compressAll({}, async (paint) => [await paint(9, 9, 'image/png', 'a.png'), await paint(8, 8, 'image/png', 'A.png'),
    await paint(7, 7, 'image/png', '<img src=x onerror=window.hacked=1>.png'), await paint(6, 6, 'image/png', 'Đà Lạt 😀.png')]);
  const [saved] = await Promise.all([page.waitForEvent('download'), page.click('#zipBtn')]);
  const { unzipSync } = await import('fflate');
  assert.deepEqual(Object.keys(unzipSync(await readFile(await saved.path()))).sort(),
    ['_img src=x onerror=window.hacked=1_.png', 'A (2).png', 'a.png', 'Đà Lạt 😀.png'].sort());
  assert.equal(await page.evaluate(() => window.hacked), undefined);
});

test('stop, clear and remove while running', async () => {
  const start = () => page.evaluate(async () => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 1500, height: 1500 });
    canvas.getContext('2d').fillRect(0, 0, 700, 700);
    const blob = await new Promise((ok) => canvas.toBlob(ok));
    const transfer = new DataTransfer();
    for (let i = 0; i < 8; i++) transfer.items.add(new File([blob], `${i}.png`, { type: 'image/png' }));
    const form = document.getElementById('settings');
    form.elements.format.value = 'webp';
    form.dispatchEvent(new Event('input'));
    const picker = document.getElementById('imageInput');
    picker.files = transfer.files;
    picker.dispatchEvent(new Event('change'));
    document.getElementById('compressBtn').click();
  });
  await page.click('#clearBtn');
  await start();
  await page.click('#compressBtn'); // stop
  await page.click('#compressBtn'); // go on
  await page.locator('.item [data-action=remove]').last().click();
  await page.waitForSelector('#compressBtn:disabled', { timeout: 60000 });
  assert.equal(await page.locator('.item .badge:visible').count(), 7);
  await page.click('#clearBtn');
  await start();
  await page.click('#clearBtn');
  assert.equal(await page.locator('.item').count(), 0);
  assert.match((await compressAll({ format: 'webp' }, async (paint) => [await paint(50, 50, 'image/png', 'a.png')]))[0], /50 × 50/);
});

test('saved settings that are damaged do not stop the page', async () => {
  for (const value of ['{', 'null', '5', '"text"', '[null,{"name":"x"}]', '{"format":"gone","quality":{},"markType":7}']) {
    await page.evaluate((v) => { for (const k of ['settings', 'presets', 'theme', 'lang']) localStorage.setItem(`image-compress.${k}`, v); }, value);
    await page.reload();
    assert.ok(await page.locator('#presets .chip').count() >= 6, value);
    assert.equal(await page.locator('[name=format]:checked').count(), 1, value);
    assert.equal(await page.locator('[name=markType]:checked').count(), 1, value);
  }
  await page.evaluate(() => localStorage.clear());
  await page.reload();
});

test('no page errors', () => assert.deepEqual(problems, []));
