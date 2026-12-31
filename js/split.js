// Splits a secret so that every part is needed. All parts but one are random bytes and the last is the
// secret combined with them, so an incomplete set says nothing about the secret, even with the password.
import { pack, unpack } from './payload.js';
const HEAD = 10; // set id 8 | index | count

function random(length) {
  const out = new Uint8Array(length);
  for (let at = 0; at < length; at += 65536) crypto.getRandomValues(out.subarray(at, at + 65536));
  return out;
}
const mixInto = (target, other) => { for (let i = 0; i < target.length; i++) target[i] ^= other[i]; };

/** Returns count secrets of type 'share', one for each cover. */
export function splitSecret(secret, count) {
  const id = random(8), last = pack(secret), bodies = [];
  for (let i = 1; i < count; i++) {
    const pad = random(last.length);
    mixInto(last, pad);
    bodies.push(pad);
  }
  return [...bodies, last].map((body, i) => {
    const data = new Uint8Array(HEAD + body.length);
    data.set(id);
    data[8] = i + 1;
    data[9] = count;
    data.set(body, HEAD);
    return { type: 'share', name: '', data };
  });
}

export const shareInfo = data => ({ id: data.subarray(0, 8).join(), index: data[8], count: data[9] });

/** Rebuilds the secret. Throws 'parts-mixed' or 'parts-missing'. */
export function joinShares(shares) {
  const parts = new Map(), { id, count } = shareInfo(shares[0]);
  for (const s of shares) {
    if (shareInfo(s).id !== id) throw new Error('parts-mixed');
    parts.set(shareInfo(s).index, s.subarray(HEAD));
  }
  if (parts.size < count) throw new Error('parts-missing');
  const [first, ...rest] = parts.values(), out = first.slice();
  for (const p of rest) mixInto(out, p);
  return unpack(out);
}
