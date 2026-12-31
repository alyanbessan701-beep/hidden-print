import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { encodePng, decodePng } from '../app/js/png.js';
import { capacityBytes } from '../app/js/pixels.js';
import { hideInImage, hideInFile, extract, sealedSize } from '../app/js/stego.js';

const enc = new TextEncoder(), dec = new TextDecoder();
const text = s => ({ type: 'text', name: '', data: enc.encode(s) });
const image = (width, height) => {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i++) data[i] = (i * 31 + (i >> 5)) & 255; // varied alpha too
  return { width, height, data };
};

test('PNG round trip is exact, including transparent pixels', async () => {
  const img = image(37, 23);
  const out = await decodePng(await encodePng(img));
  assert.equal(out.width, 37); assert.equal(out.height, 23);
  assert.deepEqual(out.data, img.data);
});

test('encoder output is a valid PNG stream', async () => {
  const png = Buffer.from(await encodePng(image(5, 4)));
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  const at = png.indexOf('IDAT'), len = png.readUInt32BE(at - 4);
  assert.equal(zlib.inflateSync(png.subarray(at + 4, at + 4 + len)).length, 4 * (5 * 4 + 1));
  assert.equal(png.readUInt32BE(at + 4 + len), zlib.crc32(png.subarray(at, at + 4 + len)));
});

test('Arabic text in image pixels', async () => {
  const png = await hideInImage(image(80, 80), text('مرحبا، سر 🔒'), 'كلمة');
  const got = await extract(png, 'كلمة');
  assert.equal(got.type, 'text'); assert.equal(dec.decode(got.data), 'مرحبا، سر 🔒');
});

test('file in any file keeps name, bytes and cover prefix', async () => {
  const cover = crypto.getRandomValues(new Uint8Array(5000));
  const data = crypto.getRandomValues(new Uint8Array(60000));
  const out = await hideInFile(cover, { type: 'file', name: 'تقرير.pdf', data }, 'pw');
  assert.deepEqual(out.subarray(0, 5000), cover);
  const got = await extract(out, 'pw');
  assert.equal(got.type, 'file'); assert.equal(got.name, 'تقرير.pdf'); assert.deepEqual(got.data, data);
});

test('exact capacity fits, one byte more is refused', async () => {
  const img = image(40, 40), room = capacityBytes(40, 40) - sealedSize(text(''));
  const ok = await hideInImage(img, text('a'.repeat(room)), 'p');
  assert.equal((await extract(ok, 'p')).data.length, room);
  await assert.rejects(hideInImage(img, text('a'.repeat(room + 1)), 'p'), /too-big/);
});

test('wrong password, clean file and tiny file give null', async () => {
  const out = await hideInFile(new Uint8Array(100), text('x'), 'right');
  assert.equal(await extract(out, 'wrong'), null);
  assert.equal(await extract(await encodePng(image(30, 30)), 'p'), null);
  assert.equal(await extract(new Uint8Array(3), 'p'), null);
});

test('modified body is reported as damaged; truncated gives null', async () => {
  const out = await hideInFile(new Uint8Array(100), text('hello'), 'p');
  const bad = out.slice(); bad[102] ^= 1;
  await assert.rejects(extract(bad, 'p'), /damaged/);
  assert.equal(await extract(out.subarray(0, out.length - 5), 'p'), null);
});

test('tail data on a PNG cover works, newest secret wins', async () => {
  let f = await hideInFile(await encodePng(image(20, 20)), text('old'), 'p');
  f = await hideInFile(f, text('new'), 'p');
  assert.equal(dec.decode((await extract(f, 'p')).data), 'new');
});

test('empty file can be hidden', async () => {
  const f = await hideInFile(new Uint8Array(9), { type: 'file', name: 'e.txt', data: new Uint8Array(0) }, 'p');
  const got = await extract(f, 'p');
  assert.equal(got.name, 'e.txt'); assert.equal(got.data.length, 0);
});

// Smallest real ZIP: one stored, empty file called "a".
const zip = () => {
  const local = Buffer.alloc(31); local.writeUInt32BE(0x504b0304); local[4] = 20; local[26] = 1; local[30] = 97;
  const dir = Buffer.alloc(47); dir.writeUInt32BE(0x504b0102); dir[4] = dir[6] = 20; dir[28] = 1; dir[46] = 97;
  const end = Buffer.alloc(22); end.writeUInt32BE(0x504b0506); end[8] = end[10] = 1; end[12] = 47; end[16] = 31;
  return new Uint8Array(Buffer.concat([local, dir, end]));
};

test('ZIP cover stays a valid ZIP, also when hidden into twice', async () => {
  let f = await hideInFile(zip(), text('old'), 'p');
  f = await hideInFile(f, text('new'.repeat(50000)), 'p');
  const buf = Buffer.from(f), end = f.length - 52 - 22;
  assert.equal(buf.readUInt32BE(end), 0x504b0506);
  assert.equal(buf.readUInt16LE(end + 20), 52);
  assert.equal(buf.readUInt32BE(buf.readUInt32LE(end + 16)), 0x504b0102);
  assert.equal(dec.decode((await extract(f, 'p')).data), 'new'.repeat(50000));
});

test('broken ZIP cover falls back to the tail', async () => {
  const f = await hideInFile(zip().slice(0, 60), text('x'), 'p');
  assert.equal(dec.decode((await extract(f, 'p')).data), 'x');
});

test('large secret in an Office file becomes a listed part with a correct checksum', async () => {
  const name = Buffer.from('[Content_Types].xml'), n = name.length;
  const local = Buffer.alloc(30 + n); local.writeUInt32BE(0x504b0304); local[4] = 20; local[26] = n; name.copy(local, 30);
  const dir = Buffer.alloc(46 + n); dir.writeUInt32BE(0x504b0102); dir[4] = dir[6] = 20; dir[28] = n; name.copy(dir, 46);
  const end = Buffer.alloc(22); end.writeUInt32BE(0x504b0506); end[8] = end[10] = 1; end[12] = dir.length; end[16] = local.length;
  const f = Buffer.from(await hideInFile(new Uint8Array(Buffer.concat([local, dir, end])), text('z'.repeat(70000)), 'p'));
  const eocd = f.length - 74, second = f.readUInt32LE(eocd + 16) + dir.length;
  assert.equal(f.readUInt16LE(eocd + 10), 2);
  assert.equal(f.readUInt32LE(eocd + 16) + f.readUInt32LE(eocd + 12), eocd);
  const at = f.readUInt32LE(second + 42), size = f.readUInt32LE(second + 20), start = at + 30 + f.readUInt16LE(at + 26);
  assert.equal(f.readUInt32BE(at), 0x504b0304);
  assert.equal(f.readUInt32LE(second + 16), zlib.crc32(f.subarray(start, start + size)));
  assert.equal((await extract(new Uint8Array(f), 'p')).data.length, 70000);
});
