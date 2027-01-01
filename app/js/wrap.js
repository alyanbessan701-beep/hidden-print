// Some kinds of file break when loose bytes follow their end. For those, the sealed data takes a form the kind allows:
//   SVG, XML, HTML -> comments, in base64
//   JSON           -> blank characters, four per byte
//   PDF            -> loose bytes, then a copy of the closing lines that lead readers to the contents table
// In each, the header is the last thing before the fixed ending, so it is found from the end of the file.
import { HEADER_SIZE } from './crypto.js';

const ascii = s => Uint8Array.from(s, c => c.charCodeAt(0));
const latin = async blob => new TextDecoder('latin1').decode(await blob.arrayBuffer());
const bytesOf = async blob => new Uint8Array(await blob.arrayBuffer());

/* ---------- Base64 ---------- */
const DIGITS = ascii('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/');
const VALUES = new Uint8Array(256);
DIGITS.forEach((c, i) => { VALUES[c] = i; });
const base64Length = n => Math.ceil(n / 3) * 4;

function toBase64(bytes) {
  const out = new Uint8Array(base64Length(bytes.length)).fill(61); // "="
  for (let i = 0, o = 0; i < bytes.length; i += 3, o += 4) {
    const n = bytes[i] << 16 | bytes[i + 1] << 8 | bytes[i + 2]; // past the end counts as 0
    out[o] = DIGITS[n >> 18];
    out[o + 1] = DIGITS[n >> 12 & 63];
    if (i + 1 < bytes.length) out[o + 2] = DIGITS[n >> 6 & 63];
    if (i + 2 < bytes.length) out[o + 3] = DIGITS[n & 63];
  }
  return out;
}

function fromBase64(text, length) {
  const out = new Uint8Array(length);
  for (let i = 0, o = 0; o < length; i += 4, o += 3) {
    const n = VALUES[text[i]] << 18 | VALUES[text[i + 1]] << 12 | VALUES[text[i + 2]] << 6 | VALUES[text[i + 3]];
    out[o] = n >> 16;
    out[o + 1] = n >> 8; // writing past the end does nothing
    out[o + 2] = n;
  }
  return out;
}

/* ---------- Comments ---------- */
const PIECE = 4 * 1024 * 1024; // XML readers refuse a single comment over about 10 MB
const OPEN = ascii('<!--'), CLOSE = ascii('-->'), BETWEEN = CLOSE.length + OPEN.length;
const HEADER_TEXT = base64Length(HEADER_SIZE);

const comments = {
  async wrap(cover, header, body) {
    if (!/^(\xef\xbb\xbf)?\s*<[?!a-z]/i.test(await latin(cover.slice(0, 1024)))) return null;
    if (!/>\s*$/.test(await latin(cover.slice(-1024)))) return null;
    const text = toBase64(body), parts = [OPEN];
    for (let at = 0; at < text.length; at += PIECE) {
      if (at) parts.push(CLOSE, OPEN);
      parts.push(text.subarray(at, at + PIECE));
    }
    return [...parts, toBase64(header), CLOSE];
  },
  async find(blob) {
    const end = blob.size - CLOSE.length, at = end - HEADER_TEXT;
    if (at < OPEN.length || await latin(blob.slice(end)) !== '-->') return null;
    return {
      header: fromBase64(await bytesOf(blob.slice(at, end)), HEADER_SIZE),
      async body(length) {
        const size = base64Length(length), pieces = Math.ceil(size / PIECE);
        const start = at - size - (pieces - 1) * BETWEEN;
        if (start < 0) return null;
        const text = new Uint8Array(size);
        for (let i = 0; i < pieces; i++) {
          const from = start + i * (PIECE + BETWEEN);
          text.set(await bytesOf(blob.slice(from, from + Math.min(PIECE, size - i * PIECE))), i * PIECE);
        }
        return fromBase64(text, length);
      },
    };
  },
};

/* ---------- Blanks ---------- */
const BLANKS = ascii(' \t\n\r');
const MAX_JSON = 50 * 1024 * 1024; // checking a file means reading all of it

function toBlanks(bytes) {
  const out = new Uint8Array(bytes.length * 4);
  for (let i = 0; i < out.length; i++) out[i] = BLANKS[bytes[i >> 2] >> (6 - (i & 3) * 2) & 3];
  return out;
}

function fromBlanks(text) {
  const out = new Uint8Array(text.length / 4);
  for (let i = 0; i < text.length; i++) out[i >> 2] = out[i >> 2] << 2 | BLANKS.indexOf(text[i]) & 3;
  return out;
}

const blanks = {
  async wrap(cover, header, body) {
    if (cover.size > MAX_JSON || !/^(\xef\xbb\xbf)?\s*[[{]/.test(await latin(cover.slice(0, 1024)))) return null;
    try { JSON.parse(await cover.text()); } catch { return null; }
    return [toBlanks(body), toBlanks(header)];
  },
  async find(blob) {
    const at = blob.size - HEADER_SIZE * 4;
    if (at < 0) return null;
    const text = await bytesOf(blob.slice(at));
    if (!text.every(c => BLANKS.includes(c))) return null;
    return {
      header: fromBlanks(text),
      body: async length => length * 4 > at ? null : fromBlanks(await bytesOf(blob.slice(at - length * 4, at))),
    };
  },
};

/* ---------- PDF ---------- */
const pdf = {
  async wrap(cover, header, body) {
    if (await latin(cover.slice(0, 5)) !== '%PDF-') return null;
    const [last] = [...(await latin(cover.slice(-1024))).matchAll(/startxref\s+(\d+)\s+%%EOF/g)].slice(-1);
    return last ? [ascii('\n'), body, header, ascii(`\nstartxref\n${last[1]}\n%%EOF\n`)] : null;
  },
  async find(blob) {
    const ending = (await latin(blob.slice(-64))).match(/\nstartxref\n\d+\n%%EOF\n$/);
    const at = ending && blob.size - ending[0].length - HEADER_SIZE;
    if (!ending || at < 0) return null;
    return {
      header: await bytesOf(blob.slice(at, at + HEADER_SIZE)),
      body: async length => length > at ? null : bytesOf(blob.slice(at - length, at)),
    };
  },
};

const kinds = [pdf, comments, blanks];

/** What to add after cover (a Blob) so that it still opens, or null when its kind needs no special form. */
export async function wrapTail(cover, header, body) {
  for (const kind of kinds) {
    const parts = await kind.wrap(cover, header, body);
    if (parts) return parts;
  }
  return null;
}

/** Returns { header, body(length) } when blob ends in one of these forms, else null. body gives null if it cannot fit. */
export async function findTail(blob) {
  for (const kind of kinds) {
    const found = await kind.find(blob);
    if (found) return found;
  }
  return null;
}
