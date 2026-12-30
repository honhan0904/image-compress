import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  editedSize, flipHorizontal, isEdited, NO_EDITS, plan, rotateRight, srcsetWidths,
} from '../js/geometry.js';
import { isAnimated, readExif, sniff, stripMetadata } from '../js/metadata.js';
import { buildAnimation, changedArea } from '../js/webp-animation.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test('plan: resize modes', () => {
  const size = (r) => { const { width, height } = plan(2000, 1000, r); return [width, height]; };
  assert.deepEqual(size({ mode: 'none' }), [2000, 1000]);
  assert.deepEqual(size({ mode: 'width', width: 500 }), [500, 250]);
  assert.deepEqual(size({ mode: 'fit', width: 500, height: 100 }), [200, 100]);
  assert.deepEqual(size({ mode: 'width', width: 4000, noEnlarge: true }), [2000, 1000]);
  assert.deepEqual(plan(2000, 1000, { mode: 'exact', width: 300, height: 300, fill: 'crop' }),
    { crop: { x: 500, y: 0, w: 1000, h: 1000 }, width: 300, height: 300 });
});

test('edits: four right turns and two flips change nothing', () => {
  const start = { ...NO_EDITS, flipX: true, crop: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 } };
  let e = start;
  for (let i = 0; i < 4; i++) e = rotateRight(e);
  e = flipHorizontal(flipHorizontal(e));
  assert.equal(e.rotate, 0);
  assert.equal(e.flipX, true);
  for (const k of ['x', 'y', 'w', 'h']) near(e.crop[k], start.crop[k]);
  assert.equal(isEdited(NO_EDITS), false);
  assert.equal(isEdited(rotateRight(NO_EDITS)), true);
  assert.equal(editedSize(400, 300, rotateRight(NO_EDITS)).width, 300);
});

test('srcset never enlarges', () => {
  assert.deepEqual(srcsetWidths([400, 800, 5000, 400], 1600), [800, 400]);
  assert.deepEqual(srcsetWidths([5000], 1600), [1600]);
});

// SOI, APP1 with GPS latitude and orientation 6, a comment, a scan, EOI
const tiff = [0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 2,
  0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0x88, 0x25, 0, 4, 0, 0, 0, 1, 0, 0, 0, 38, 0, 0, 0, 0,
  0, 1, 0, 2, 0, 5, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0];
const jpeg = Uint8Array.from([0xff, 0xd8,
  0xff, 0xe1, 0, tiff.length + 8, 0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff,
  0xff, 0xfe, 0, 4, 65, 66,
  0xff, 0xda, 0, 2, 1, 2, 0xff, 0, 3, 0xff, 0xd9, 9, 9]);

test('EXIF: found, then removed while orientation stays', () => {
  assert.equal(sniff(jpeg), 'jpeg');
  assert.equal(readExif(jpeg).gps, true);
  assert.equal(readExif(jpeg).orientation, 6);
  const clean = stripMetadata(jpeg, 'jpeg');
  assert.equal(readExif(clean).gps, false);
  assert.equal(readExif(clean).orientation, 6);
  assert.deepEqual([...clean.slice(-11)], [0xff, 0xda, 0, 2, 1, 2, 0xff, 0, 3, 0xff, 0xd9]);
});

test('animated WebP: changed area and container', () => {
  const a = new Uint8ClampedArray(8 * 8 * 4);
  const b = a.slice();
  assert.equal(changedArea(a, b, 8, 8), null);
  b[(5 * 8 + 3) * 4] = 255;
  assert.deepEqual(changedArea(a, b, 8, 8), { x: 2, y: 4, width: 2, height: 2 });
  const still = Uint8Array.from([...Buffer.from('RIFF\0\0\0\0WEBPVP8L'), 1, 0, 0, 0, 7, 0]);
  const frame = { webp: still, x: 0, y: 0, width: 8, height: 8, duration: 80 };
  const out = buildAnimation([frame, frame], 8, 8, 0);
  assert.equal(new DataView(out.buffer).getUint32(4, true), out.length - 8);
  assert.equal(sniff(out), 'webp');
  assert.equal(isAnimated(out, 'webp'), true);
});
