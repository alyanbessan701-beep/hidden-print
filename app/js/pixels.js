// One bit in the lowest bit of each R, G and B value. Alpha is never touched.
const at = i => Math.floor(i / 3) * 4 + (i % 3);

export const capacityBytes = (width, height) => Math.floor((width * height * 3) / 8);

export function writeBits(rgba, bytes, offset = 0) {
  let i = offset * 8;
  for (const byte of bytes) {
    for (let bit = 7; bit >= 0; bit--, i++) {
      const p = at(i);
      rgba[p] = (rgba[p] & 254) | ((byte >> bit) & 1);
    }
  }
}

export function readBits(rgba, offset, count) {
  const out = new Uint8Array(count);
  let i = offset * 8;
  for (let n = 0; n < count; n++) {
    let byte = 0;
    for (let bit = 0; bit < 8; bit++, i++) byte = (byte << 1) | (rgba[at(i)] & 1);
    out[n] = byte;
  }
  return out;
}
