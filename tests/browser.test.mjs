// Runs the real page in Chromium: npx playwright install chromium
// (or set CHROMIUM_PATH to a browser you already have)
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';

const root = new URL('..', import.meta.url).pathname;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };
let server;
let browser;
let page;
const problems = [];

before(async () => {
  server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    try {
      const body = await readFile(join(root, path === '/' ? 'index.html' : path));
      res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? (path === '/' ? 'text/html' : 'application/octet-stream') }).end(body);
    } catch { res.writeHead(404).end(); }
  }).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  page = await browser.newPage({ locale: 'en-US' });
  page.on('pageerror', (e) => problems.push(e.message));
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

test('no page errors', () => assert.deepEqual(problems, []));
