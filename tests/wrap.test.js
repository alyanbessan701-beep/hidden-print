import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { hideInBlob, hideInFile, extractBlob, extract } from '../app/js/stego.js';
import { seal } from '../app/js/crypto.js';
import { pack } from '../app/js/payload.js';

const enc = new TextEncoder(), latin = new TextDecoder('latin1');
const bytes = async blob => new Uint8Array(await blob.arrayBuffer());
const file = n => ({ type: 'file', name: 'سر.bin', data: new Uint8Array(randomBytes(n)) });
const svg = enc.encode('<svg xmlns="http://www.w3.org/2000/svg"><rect width="4" height="4"/></svg>\n');
const json = enc.encode('{"note":"تجربة","items":[1,2]}\n');
const pdf = enc.encode('%PDF-1.4\n1 0 obj\n<<>>\nendobj\nxref\n0 1\ntrailer\n<<>>\nstartxref\n30\n%%EOF\n');

test('SVG stays well-formed: what is added is only comments', async () => {
  for (const n of [0, 1, 2, 3, 50000]) {
    const out = latin.decode(await bytes(await hideInBlob(new Blob([svg]), file(n), 'k')));
    assert.ok(out.startsWith(latin.decode(svg)));
    assert.match(out.slice(svg.length), /^(<!--[A-Za-z0-9+/=]*-->)+$/);
  }
});

test('JSON still parses to the same value', async () => {
  const out = await hideInBlob(new Blob([json]), file(50000), 'k');
  assert.deepEqual(JSON.parse(await out.text()), JSON.parse(new TextDecoder().decode(json)));
});

test('PDF ends with a pointer to its own table, however big the secret', async () => {
  for (const n of [1, 50000]) {
    const out = await bytes(await hideInBlob(new Blob([pdf]), file(n), 'k'));
    assert.deepEqual(out.subarray(0, pdf.length), pdf);
    assert.match(latin.decode(out.subarray(-32)), /\nstartxref\n30\n%%EOF\n$/);
  }
});

test('secrets return from each kind, hiding again replaces, wrong password finds nothing', async () => {
  await Promise.all([svg, json, pdf].flatMap(cover => [0, 1, 2, 3, 1000, 50000].map(async n => {
    const secret = file(n), out = await hideInBlob(new Blob([cover]), secret, 'k');
    assert.deepEqual(await extractBlob(out, 'k'), secret);
    if (n !== 1000) return;
    assert.deepEqual(await extract(await bytes(out), 'k'), secret);
    assert.deepEqual(await extract(await hideInFile(cover, secret, 'k'), 'k'), secret);
    assert.equal(await extractBlob(out, 'x'), null);
    const newer = file(7);
    assert.deepEqual(await extractBlob(await hideInBlob(out, newer, 'n'), 'n'), newer);
  })));
});

test('a secret longer than one comment returns', async () => {
  const secret = file(7 * 1024 * 1024);
  const out = await hideInBlob(new Blob([svg]), secret, 'k');
  assert.ok(Buffer.from((await extractBlob(out, 'k')).data).equals(Buffer.from(secret.data)));
});

test('files made by earlier versions still open', async () => {
  for (const cover of [svg, json, pdf]) {
    const secret = file(300), { header, body } = await seal(pack(secret), 'k');
    assert.deepEqual(await extractBlob(new Blob([cover, body, header]), 'k'), secret);
  }
});

test('a changed character in the hidden part is reported as damaged', async () => {
  for (const cover of [svg, json, pdf]) {
    const out = await bytes(await hideInBlob(new Blob([cover]), file(1000), 'k')), at = cover.length + 200;
    out[at] = cover === json ? (out[at] === 32 ? 9 : 32) : out[at] === 65 ? 66 : 65;
    await assert.rejects(extractBlob(new Blob([out]), 'k'), /damaged/);
  }
});

test('broken JSON and a PDF without a table pointer are still usable covers', async () => {
  for (const cover of ['{not json', '%PDF-1.4\nnothing', '<', '']) {
    const secret = file(20);
    assert.deepEqual(await extractBlob(await hideInBlob(new Blob([cover]), secret, 'k'), 'k'), secret);
  }
});
