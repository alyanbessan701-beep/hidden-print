// Hides a secret in ordinary text as a run of zero-width characters, two bits in each.
import { HEADER_SIZE, seal, openHeader, openBody } from './crypto.js';
import { concat } from './png.js';
const MARKS = ['\u200b', '\u200c', '\u200d', '\u2060'];
const GUARD = '\u200b'; // keeps joiners away from Arabic letters, whose shape they would change
export const MAX_MESSAGE = 60000; // characters; WhatsApp stops at 65536

export async function hideInText(cover, secret, password) {
  const { header, body } = await seal(new TextEncoder().encode(secret), password);
  let run = '';
  for (const byte of concat([header, body])) for (let s = 6; s >= 0; s -= 2) run += MARKS[(byte >> s) & 3];
  const at = cover.indexOf(' ') + 1 || cover.length;
  const out = cover.slice(0, at) + GUARD + run + GUARD + cover.slice(at);
  if (out.length > MAX_MESSAGE) throw new Error('message-long');
  return out;
}

/** Returns the secret text, or null. Throws 'damaged'. */
export async function readFromText(text, password) {
  // Emoji and Persian text use a few of these characters, never hundreds in a row.
  for (const [found] of text.matchAll(/[\u200b\u200c\u200d\u2060]{200,}/g)) {
    const run = found.slice(1, -1), bytes = new Uint8Array(run.length >> 2);
    for (let i = 0; i < bytes.length * 4; i++) bytes[i >> 2] = (bytes[i >> 2] << 2) | MARKS.indexOf(run[i]);
    const opened = await openHeader(bytes.subarray(0, HEADER_SIZE), password);
    if (!opened) continue;
    return new TextDecoder().decode(await openBody(opened, bytes.slice(HEADER_SIZE, HEADER_SIZE + opened.length)));
  }
  return null;
}
