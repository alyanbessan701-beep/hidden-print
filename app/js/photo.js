// Hiding that survives a picture being compressed again, as messaging apps do when it is sent as a photo.
// Bits go into the coarse pattern of each 8x8 block of brightness, the part JPEG keeps best. An error
// correcting code (rate 1/2, 64 states) and repetition across the picture repair what is still lost.
// Smooth areas, where a change would show, are left alone when the rest is enough. The reader finds out which
// share of the picture was used by trying each and keeping the one whose header agrees best with the code.
import { HEADER_SIZE } from './crypto.js';
const LONG_SIDE = 1280; // small enough that apps are not expected to shrink it further
export const SHARES = [.2, .3, .4, .5, .6, .75, 1]; // of the blocks, those with most detail first
const STEP = 20, MAX_REPEAT = 10, MIN_REPEAT = 2;
const COEFFICIENTS = [[0, 1], [1, 0], [1, 1], [0, 2], [2, 0], [1, 2]];
const BASIS = COEFFICIENTS.map(([v, u]) => Float32Array.from({ length: 64 }, (_, i) => {
  const wave = (k, x) => (k ? .5 : Math.SQRT1_2 / 2) * Math.cos((2 * x + 1) * k * Math.PI / 16);
  return wave(v, i >> 3) * wave(u, i & 7);
}));

/** Every picture is brought to this size, so a resized copy can be brought back to it. */
export function photoSize(width, height) {
  const side = n => Math.max(8, Math.round(LONG_SIDE * n / Math.max(width, height) / 8) * 8);
  return { width: side(width), height: side(height) };
}

const codedBits = bytes => (bytes * 8 + 6) * 2;
const HEADER_SLOTS = codedBits(HEADER_SIZE) * MAX_REPEAT;
const slotCount = ({ width, height }) => (width >> 3) * (height >> 3) * COEFFICIENTS.length;
const repeats = (slots, bytes) => Math.min(MAX_REPEAT, Math.floor((slots - HEADER_SLOTS) / codedBits(bytes)));

/** Bytes of sealed data a picture of this original size can carry. */
export const photoCapacity = (width, height) =>
  Math.max(0, Math.floor(((slotCount(photoSize(width, height)) - HEADER_SLOTS) / MIN_REPEAT / 2 - 6) / 8) + HEADER_SIZE);

// A fixed shuffle spreads neighbouring bits over the whole picture.
function shuffled(count) {
  const order = Uint32Array.from({ length: count }, (_, i) => i);
  let seed = 0x9e3779b9;
  for (let i = count - 1; i > 0; i--) {
    seed = (seed + 0x6d2b79f5) | 0;
    let r = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    const j = ((r ^ (r >>> 14)) >>> 0) % (i + 1), keep = order[i];
    order[i] = order[j];
    order[j] = keep;
  }
  return order;
}

const parity = v => { v ^= v >> 4; v ^= v >> 2; return (v ^ (v >> 1)) & 1; };
// For a 7-bit window of input: the two output bits.
const OUT = Uint8Array.from({ length: 128 }, (_, w) => parity(w & 0o171) << 1 | parity(w & 0o133));

function encode(bytes) {
  const out = new Uint8Array(codedBits(bytes.length));
  for (let i = 0, window = 0; i < out.length / 2; i++) {
    const bit = i < bytes.length * 8 ? (bytes[i >> 3] >> (7 - (i & 7))) & 1 : 0;
    window = (window >> 1) | (bit << 6);
    out[i * 2] = OUT[window] >> 1;
    out[i * 2 + 1] = OUT[window] & 1;
  }
  return out;
}

/** soft: one number per coded bit, positive for 0 and negative for 1. */
function decode(soft, length) {
  const steps = soft.length / 2, from = new Uint8Array(steps * 64);
  let score = new Float64Array(64).fill(-1e9), next = new Float64Array(64);
  score[0] = 0;
  for (let i = 0; i < steps; i++) {
    const a = soft[i * 2], b = soft[i * 2 + 1];
    for (let state = 0; state < 64; state++) { // state = the last 6 input bits, newest on top
      const low = (state << 1) & 63, bit = state >> 5;
      let best = -Infinity, pick = 0;
      for (let last = 0; last < 2; last++) {
        const before = low | last, out = OUT[(bit << 6) | before];
        const total = score[before] + (out & 2 ? -a : a) + (out & 1 ? -b : b);
        if (total > best) { best = total; pick = last; }
      }
      next[state] = best;
      from[i * 64 + state] = pick;
    }
    [score, next] = [next, score];
  }
  const bytes = new Uint8Array(length);
  for (let i = steps - 1, state = 0; i >= 0; i--) {
    if (i < length * 8) bytes[i >> 3] |= (state >> 5) << (7 - (i & 7));
    state = ((state << 1) & 63) | from[i * 64 + state];
  }
  return bytes;
}

function readBlock(data, width, block, y) {
  const across = width >> 3, start = (Math.floor(block / across) * 8 * width + (block % across) * 8) * 4;
  for (let i = 0; i < 64; i++) {
    const p = start + ((i >> 3) * width + (i & 7)) * 4;
    y[i] = .299 * data[p] + .587 * data[p + 1] + .114 * data[p + 2];
  }
  return start;
}
function project(y, basis) {
  let sum = 0;
  for (let i = 0; i < 64; i++) sum += y[i] * basis[i];
  return sum;
}

/** How much detail a block holds, leaving out its average brightness. */
function detail(y) {
  let sum = 0, squares = 0;
  for (let i = 0; i < 64; i++) { sum += y[i]; squares += y[i] * y[i]; }
  return Math.sqrt(Math.max(0, squares - sum * sum / 64));
}

const cutoff = (details, share) => share < 1 ? details.slice().sort()[Math.floor(details.length * (1 - share))] : 0;

/** Changes image.data in place, using only this one of SHARES.
 *  The image must already have a photoSize(). */
export function writePhoto(image, header, body, share = 1) {
  const { width, height, data } = image, slots = slotCount(image), repeat = repeats(slots, body.length);
  if (repeat < MIN_REPEAT) throw new Error('too-big');
  const order = shuffled(slots), bits = new Int8Array(slots).fill(-1);
  const put = (coded, start, times) => {
    for (let r = 0, at = start; r < times; r++) for (const bit of coded) bits[order[at++]] = bit;
  };
  put(encode(header), 0, MAX_REPEAT);
  put(encode(body), HEADER_SLOTS, repeat);

  const y = new Float32Array(64), change = new Float32Array(64), n = COEFFICIENTS.length;
  const details = Float32Array.from({ length: slots / n }, (_, block) => { readBlock(data, width, block, y); return detail(y); });
  const least = cutoff(details, share);
  for (let block = 0; block < details.length; block++) {
    if (details[block] < least) continue;
    for (let pass = 0; pass < 4; pass++) { // later passes repair what clipping to 0..255 undid
      const start = readBlock(data, width, block, y);
      let worst = 0;
      change.fill(0);
      for (let k = 0; k < n; k++) {
        const bit = bits[block * n + k];
        if (bit < 0) continue;
        const now = project(y, BASIS[k]), goal = (Math.round((now / STEP - bit) / 2) * 2 + bit) * STEP;
        worst = Math.max(worst, Math.abs(goal - now));
        for (let i = 0; i < 64; i++) change[i] += (goal - now) * BASIS[k][i];
      }
      if (worst < 1.5) break;
      let over = 0, under = 0;
      for (let i = 0; i < 64; i++) {
        const p = start + ((i >> 3) * width + (i & 7)) * 4;
        over = Math.max(over, Math.max(data[p], data[p + 1], data[p + 2]) + change[i] - 255);
        under = Math.max(under, -Math.min(data[p], data[p + 1], data[p + 2]) - change[i]);
      }
      const shift = over && !under ? -Math.min(over, 16) : under && !over ? Math.min(under, 16) : 0;
      for (let i = 0; i < 64; i++) {
        const p = start + ((i >> 3) * width + (i & 7)) * 4;
        for (let c = 0; c < 3; c++) data[p + c] = Math.max(0, Math.min(255, Math.round(data[p + c] + change[i] + shift)));
      }
    }
  }
}

/** Returns a reader: header() gives the 52 header bytes, body(length) the sealed body or null if impossible. */
export function openPhoto(image) {
  const { width, height, data } = image, slots = slotCount(image), order = shuffled(slots);
  if (slots < HEADER_SLOTS) return null;
  const n = COEFFICIENTS.length, soft = new Float32Array(slots), y = new Float32Array(64), details = new Float32Array(slots / n);
  for (let block = 0; block < (width >> 3) * (height >> 3); block++) {
    readBlock(data, width, block, y);
    details[block] = detail(y);
    for (let k = 0; k < n; k++) soft[block * n + k] = Math.cos(Math.PI * project(y, BASIS[k]) / STEP);
  }
  const gather = (length, start, times, least) => {
    const sums = new Float32Array(codedBits(length)), edge = least * .4 + 1; // compression removes some detail
    for (let r = 0, at = start; r < times; r++) for (let i = 0; i < sums.length; i++) {
      const slot = order[at++], has = details[Math.floor(slot / n)];
      sums[i] += soft[slot] * (has >= least ? 1 : has <= edge ? .02 : .02 + .98 * (has - edge) / (least - edge));
    }
    return sums;
  };
  let best = null;
  for (const share of SHARES) {
    const least = cutoff(details, share), sums = gather(HEADER_SIZE, 0, MAX_REPEAT, least), bytes = decode(sums, HEADER_SIZE);
    let agree = 0, total = 0;
    encode(bytes).forEach((bit, i) => { agree += bit ? -sums[i] : sums[i]; total += Math.abs(sums[i]); });
    if (!best || agree / total > best.fit) best = { fit: agree / total, least, bytes };
  }
  const take = (length, start, times) => decode(gather(length, start, times, best.least), length);
  return {
    header: () => best.bytes,
    body(length) {
      const repeat = repeats(slots, length);
      return repeat < MIN_REPEAT ? null : take(length, HEADER_SLOTS, repeat);
    },
  };
}
