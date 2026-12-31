// Own PNG codec: canvas would alter pixel values (premultiplied alpha, privacy noise),
// and one changed bit is enough to lose the hidden data.
export const MAX_PIXELS = 16777216; // iPhone canvas limit
const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

const crcTable = new Uint32Array(256).map((_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});
export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(name, data) {
  const out = new Uint8Array(12 + data.length), view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = name.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

export function concat(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

function paeth(a, b, c) {
  const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

export async function encodePng({ width, height, data }) {
  const stride = width * 4, raw = new Uint8Array((stride + 1) * height);
  for (let y = 0, o = 0; y < height; y++) {
    raw[o++] = 4; // Paeth filter
    const row = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? data[row + x - 4] : 0;
      const b = y ? data[row + x - stride] : 0;
      const c = x >= 4 && y ? data[row + x - stride - 4] : 0;
      raw[o++] = data[row + x] - paeth(a, b, c);
    }
  }
  const packed = new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'));
  const idat = new Uint8Array(await new Response(packed).arrayBuffer());
  const ihdr = new Uint8Array(13), view = new DataView(ihdr.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  ihdr.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA, not interlaced
  return concat([new Uint8Array(SIGNATURE), chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', new Uint8Array(0))]);
}

async function inflate(parts, size) {
  const out = new Uint8Array(size);
  const reader = new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  let at = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (at + value.length > size) { reader.cancel().catch(() => {}); return null; }
    out.set(value, at);
    at += value.length;
  }
  return at === size ? out : null;
}

/** Reads 8-bit RGB/RGBA PNGs, which covers everything this app writes. Anything else gives null. */
export async function decodePng(bytes) {
  try {
    if (SIGNATURE.some((b, i) => bytes[i] !== b)) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const width = view.getUint32(16), height = view.getUint32(20);
    const channels = { 2: 3, 6: 4 }[bytes[25]];
    if (bytes[24] !== 8 || !channels || bytes[28] || !width || !height || width * height > MAX_PIXELS) return null;
    const parts = [];
    for (let p = 8; p + 12 <= bytes.length;) {
      const length = view.getUint32(p), name = String.fromCharCode(...bytes.subarray(p + 4, p + 8));
      if (name === 'IDAT') parts.push(bytes.subarray(p + 8, p + 8 + length));
      if (name === 'IEND') break;
      p += 12 + length;
    }
    const stride = width * channels, raw = await inflate(parts, (stride + 1) * height);
    if (!raw) return null;
    const px = new Uint8Array(stride * height);
    for (let y = 0; y < height; y++) {
      const src = y * (stride + 1) + 1, row = y * stride, filter = raw[src - 1];
      for (let x = 0; x < stride; x++) {
        const a = x >= channels ? px[row + x - channels] : 0;
        const b = y ? px[row + x - stride] : 0;
        const c = x >= channels && y ? px[row + x - stride - channels] : 0;
        const guess = filter === 0 ? 0 : filter === 1 ? a : filter === 2 ? b : filter === 3 ? (a + b) >> 1 : paeth(a, b, c);
        px[row + x] = raw[src + x] + guess;
      }
    }
    if (channels === 4) return { width, height, data: px };
    const data = new Uint8Array(width * height * 4).fill(255);
    for (let i = 0, j = 0; i < px.length; i += 3, j += 4) {
      data[j] = px[i]; data[j + 1] = px[i + 1]; data[j + 2] = px[i + 2];
    }
    return { width, height, data };
  } catch {
    return null;
  }
}
