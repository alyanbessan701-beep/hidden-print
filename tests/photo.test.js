import test from 'node:test';
import assert from 'node:assert/strict';
import { sealForPhoto, extractPhoto, sealedSize } from '../app/js/stego.js';
import { photoSize, photoCapacity } from '../app/js/photo.js';

async function hideInPhoto(image, secret, password, share) {
  const { write, check } = await sealForPhoto(secret, password);
  write(image, share);
  return check;
}
const text = n => ({ type: 'text', name: '', data: crypto.getRandomValues(new Uint8Array(n)) });
function picture(width, height, tone) {
  const data = new Uint8Array(width * height * 4).fill(255);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) for (let c = 0; c < 3; c++) data[(y * width + x) * 4 + c] = tone(x, y, c);
  return { width, height, data };
}
const scenery = (x, y, c) => 120 + 70 * Math.sin(x / 37 + c) * Math.cos(y / 29) + 25 * Math.sin(x * y / 400) + Math.random() * 12;

// What JPEG does to brightness: round each 8x8 frequency to the standard table at this quality.
const TABLE = [16,11,10,16,24,40,51,61,12,12,14,19,26,58,60,55,14,13,16,24,40,57,69,56,14,17,22,29,51,87,80,62,18,22,37,56,68,109,103,77,24,35,55,64,81,104,113,92,49,64,78,87,103,121,120,101,72,92,95,98,112,100,103,99];
const W = Array.from({ length: 8 }, (_, k) => Array.from({ length: 8 }, (_, x) => (k ? .5 : Math.SQRT1_2 / 2) * Math.cos((2 * x + 1) * k * Math.PI / 16)));
function jpeg({ width, height, data }, quality) {
  const scale = quality < 50 ? 50 / quality : 2 - quality / 50, out = data.slice();
  const pass = (m, inverse) => { const r = new Float64Array(64); for (let a = 0; a < 8; a++) for (let b = 0; b < 8; b++) { let s = 0; for (let i = 0; i < 8; i++) s += m[a * 8 + i] * (inverse ? W[i][b] : W[b][i]); r[b * 8 + a] = s; } return r; };
  for (let by = 0; by < height; by += 8) for (let bx = 0; bx < width; bx += 8) {
    const m = new Float64Array(64), at = i => ((by + (i >> 3)) * width + bx + (i & 7)) * 4;
    for (let i = 0; i < 64; i++) m[i] = .299 * data[at(i)] + .587 * data[at(i) + 1] + .114 * data[at(i) + 2];
    const f = pass(pass(m)).map((v, i) => { const q = Math.max(1, Math.round(TABLE[i] * scale)); return Math.round(v / q) * q; });
    pass(pass(f, true), true).forEach((v, i) => { for (let c = 0; c < 3; c++) out[at(i) + c] = Math.max(0, Math.min(255, Math.round(data[at(i) + c] + v - m[i]))); });
  }
  return { width, height, data: out };
}

test('photo: the secret survives strong compression, even at full capacity', async () => {
  const { width, height } = photoSize(1600, 1200), room = photoCapacity(1600, 1200);
  assert.ok(room > 3000, String(room));
  const full = text(room - sealedSize(text(0)));
  const image = picture(width, height, scenery), check = await hideInPhoto(image, full, 'k');
  assert.deepEqual(await extractPhoto(jpeg(image, 60), 'k'), full);
  assert.equal(await extractPhoto(jpeg(image, 60), 'other'), null);
  const small = picture(width, height, scenery), secret = text(200), checkSmall = await hideInPhoto(small, secret, 'k');
  assert.ok(checkSmall(jpeg(jpeg(small, 70), 45)));
  assert.ok(!check(picture(width, height, scenery)));
});

test('photo: plain white, black and strongly coloured pictures work', async () => {
  for (const tone of [() => 255, () => 0, (x, y, c) => c === 2 ? 255 : 0]) {
    const image = picture(1280, 720, tone), check = await hideInPhoto(image, text(150), 'k');
    assert.ok(check(jpeg(image, 60)));
  }
});

test('photo: one byte too many is refused', async () => {
  const image = picture(1280, 720, scenery), room = photoCapacity(1280, 720);
  await assert.rejects(hideInPhoto(image, text(room - sealedSize(text(0)) + 1), 'k'), /too-big/);
});

test('photo: smooth areas stay untouched when a share of the picture is enough', async () => {
  const half = (x, y, c) => y < 360 ? 180 - y / 9 : scenery(x, y, c);
  const image = picture(1280, 720, half), before = image.data.slice(), check = await hideInPhoto(image, text(200), 'k', .4);
  assert.deepEqual(image.data.subarray(0, 1280 * 352 * 4), before.subarray(0, 1280 * 352 * 4));
  assert.ok(check(jpeg(image, 60)));
});
