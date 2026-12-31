import test from 'node:test';
import assert from 'node:assert/strict';
import { hideInBlob, hideInFile, extractBlob, extract } from '../app/js/stego.js';

const secret = { type: 'file', name: 'سر.mp4', data: crypto.getRandomValues(new Uint8Array(50000)) };
const mp4 = Uint8Array.from([0, 0, 0, 16, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 2, 0, 0, 0, 0, 12, 0x6d, 0x64, 0x61, 0x74, 1, 2, 3, 4]);
const webm = Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 0x84, 1, 2, 3, 4, 5, 6, 7, 8]);

test('video: the added data is one well-formed block that players skip', async () => {
  const made = new Uint8Array(await (await hideInBlob(new Blob([mp4]), secret, 'k')).arrayBuffer()), v = new DataView(made.buffer);
  assert.deepEqual(made.subarray(0, mp4.length), mp4);
  assert.equal(v.getUint32(mp4.length + 4), 0x66726565);
  assert.equal(mp4.length + v.getUint32(mp4.length), made.length);
  const other = new Uint8Array(await (await hideInBlob(new Blob([webm]), secret, 'k')).arrayBuffer()), w = new DataView(other.buffer);
  assert.equal(other[webm.length], 0xec);
  assert.equal(webm.length + 9 + Number(w.getBigUint64(webm.length + 1) & ((1n << 56n) - 1n)), other.length);
});

test('video: both ways of reading agree, hiding again replaces, wrong password finds nothing', async () => {
  for (const cover of [mp4, webm, new Uint8Array(3)]) {
    const blob = await hideInBlob(new Blob([cover]), secret, 'k');
    assert.deepEqual(await extractBlob(blob, 'k'), secret);
    assert.deepEqual(await extract(new Uint8Array(await blob.arrayBuffer()), 'k'), secret);
    assert.deepEqual(await extractBlob(new Blob([await hideInFile(cover, secret, 'k')]), 'k'), secret);
    assert.equal(await extractBlob(blob, 'x'), null);
    const newer = { type: 'text', name: '', data: new Uint8Array([65]) };
    assert.deepEqual(await extractBlob(await hideInBlob(blob, newer, 'k'), 'k'), newer);
  }
});
