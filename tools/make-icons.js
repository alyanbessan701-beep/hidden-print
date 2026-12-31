// Draws the icon: a fingerprint around a keyhole, breaking up into data at one side.
import fs from 'node:fs';
import { encodePng } from '../app/js/png.js';
import { print } from '../app/js/mark.js';
const S = 4, CELL = .125;
function colour(x, y) { // unit coordinates
  let u = (x - .5) / .315, v = (y - .5) / .315;
  if (u * .9 + v > .62) { // data side: square cells with gaps
    const cu = Math.floor(u / CELL), cv = Math.floor(v / CELL);
    if (u / CELL - cu > .8 || v / CELL - cv > .8) return ground(x, y);
    u = (cu + .4) * CELL; v = (cv + .4) * CELL;
    if ((cu * 7 + cv * 5 + 90) % 6 === 0) return ground(x, y);
  }
  const hit = print(u, v, .235, .33);
  return hit === 2 ? [255, 208, 46] : hit ? [104, 203, 255] : ground(x, y);
}
function ground(x, y) {
  const k = Math.max(0, 1 - Math.hypot(x - .5, y - .5) / .62);
  return [9 + 9 * k, 12 + 24 * k, 17 + 38 * k];
}
for (const n of [192, 512]) {
  const data = new Uint8Array(n * n * 4).fill(255);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const sum = [0, 0, 0];
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++)
      colour((x + (i + .5) / S) / n, (y + (j + .5) / S) / n).forEach((v, k) => { sum[k] += v; });
    sum.forEach((v, k) => { data[(y * n + x) * 4 + k] = v / (S * S); });
  }
  fs.writeFileSync(`app/icons/icon-${n}.png`, await encodePng({ width: n, height: n, data }));
}
