import test from 'node:test';
import assert from 'node:assert/strict';
import { bundle, unbundle } from '../app/js/payload.js';
import { hideInFile, extract } from '../app/js/stego.js';
import { hideInText, readFromText } from '../app/js/message.js';
import { suggestPassword, strength } from '../app/js/password.js';
import { splitSecret, joinShares, shareInfo } from '../app/js/split.js';

test('several files, one empty, travel as one secret', async () => {
  const files = [{ name: 'أول.txt', data: new Uint8Array([1, 2]) }, { name: 'b', data: new Uint8Array(0) }, { name: 'c', data: new Uint8Array(70000).fill(9) }];
  const got = await extract(await hideInFile(new Uint8Array(10), bundle(files), 'p'), 'p');
  assert.equal(got.type, 'bundle');
  assert.deepEqual(unbundle(got.data).map(({ name, data }) => ({ name, data })), files);
});

test('message: visible text is unchanged, secret comes back, emoji joiners do no harm', async () => {
  const cover = 'صباح الخير 👨‍👩‍👧 كيفك اليوم؟';
  const out = await hideInText(cover, 'الموعد الساعة ٨ 🔒', 'سر');
  assert.equal(out.replace(/[\u200b\u200c\u200d\u2060]{200,}/, ''), cover);
  assert.equal(await readFromText('مقدمة ' + out + '\nذيل', 'سر'), 'الموعد الساعة ٨ 🔒');
  assert.equal(await readFromText(out, 'غلط'), null);
  assert.equal(await readFromText(cover, 'سر'), null);
});

test('message: one-word cover works, oversize is refused, cut message is damaged', async () => {
  const out = await hideInText('مرحبا', 'x'.repeat(50), 'p');
  assert.equal(await readFromText(out, 'p'), 'x'.repeat(50));
  await assert.rejects(readFromText(out.slice(0, -30), 'p'), /damaged/);
  await assert.rejects(hideInText('a b', 'x'.repeat(20000), 'p'), /message-long/);
});

test('password strength and suggestion', () => {
  for (const weak of ['a', '12345678901234', 'aaaaaaaaaaaaaaaa', 'password2026!', 'سر123']) assert.equal(strength(weak), 1, weak);
  assert.equal(strength(''), 0);
  for (let i = 0; i < 200; i++) {
    const p = suggestPassword();
    assert.match(p, /^([a-z2-9]{4}-){3}[a-z2-9]{4}$/);
    assert.ok(strength(p) >= 2, p);
  }
});

test('split: all parts together give the secret back, in any order and with repeats', async () => {
  const secret = { type: 'file', name: 'سر.bin', data: crypto.getRandomValues(new Uint8Array(60000)) };
  for (const n of [2, 5]) {
    const parts = splitSecret(secret, n);
    assert.equal(parts.length, n);
    const back = [];
    for (const p of parts) back.push((await extract(await hideInFile(new Uint8Array(5), p, 'k'), 'k')).data);
    assert.deepEqual(shareInfo(back[1]).index, 2);
    assert.deepEqual(joinShares([...back].reverse().concat(back[0])), secret);
  }
});

test('split: a missing or foreign part is refused', () => {
  const secret = { type: 'text', name: '', data: new Uint8Array(100000).fill(65) };
  const a = splitSecret(secret, 3).map(p => p.data), b = splitSecret(secret, 3).map(p => p.data);
  assert.throws(() => joinShares(a.slice(0, 2)), /parts-missing/);
  assert.throws(() => joinShares([a[0], a[1], b[2]]), /parts-mixed/);
  // No part holds readable content, not even the last one.
  for (const p of a) assert.ok(p.filter(v => v === 65).length < 1000);
});
