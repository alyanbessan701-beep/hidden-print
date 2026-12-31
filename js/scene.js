// The examination table at the top of the page: a field of data cells shaped like the chosen cover, and a
// fingerprint that is the secret. Hide: a scan turns the print into cells until it is lost among them.
// Extract: the scan brings it back out.
import { print } from './mark.js';
const BLUE = '88,196,255', YELLOW = '#ffd02e', CELL = 8;
const clamp = v => Math.max(0, Math.min(1, v));
const noise = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };

// Brightness of the cover at x, y (both 0..1).
const covers = {
  image: (x, y) => y > .62 - .2 * Math.sin(x * 7 + 1) - .1 * Math.sin(x * 17) ? .75 : Math.hypot((x - .2) * 3.4, y - .25) < .13 ? 1 : .22,
  audio: (x, y) => Math.abs(y - .5) < .06 + .4 * Math.abs(Math.sin(x * 23) * Math.sin(x * 5.3 + .6)) ? .9 : .12,
  video: (x, y) => y < .16 || y > .84 ? (Math.abs(y - .5) > .38 && Math.abs(y - .5) < .46 && Math.floor(x * 44) % 2 ? .95 : .3) : x * 5 % 1 < .06 ? .06 : .3 + .5 * noise(Math.floor(x * 5), 7),
  text: (x, y) => Math.floor(y * 9) % 2 && x > .06 && x < .7 + .26 * noise(Math.floor(y * 9), 3) ? .85 : .12,
  file: (x, y) => (Math.floor(x * 34) % 3 ? .3 + .6 * noise(Math.floor(x * 34), Math.floor(y * 18)) : .06),
};

function drawPrint(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const c = canvas.getContext('2d'), image = c.createImageData(width, height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let ridge = 0, key = 0;
    for (const [i, j] of [[.25, .25], [.75, .25], [.25, .75], [.75, .75]]) {
      const hit = print(((x + i) / width * 2 - 1) * 1.02, ((y + j) / height * 2 - 1) * 1.33);
      if (hit === 1) ridge++;
      if (hit === 2) key++;
    }
    image.data.set(key ? [255, 208, 46, key * 64 - 1] : [120, 209, 255, ridge ? ridge * 64 - 1 : 0], (y * width + x) * 4);
  }
  c.putImageData(image, 0, 0);
  return canvas;
}

/** view() returns { mode: 'hide' | 'extract', cover, rtl }. pulse() lights the field up. */
export function startScene(canvas, view) {
  const c = canvas.getContext('2d'), still = matchMedia('(prefers-reduced-motion: reduce)');
  let time = 0, last = 0, shown = '', mode = '', energy = 0, sprite = null, size = '';

  function draw(v) {
    const W = canvas.clientWidth, H = canvas.clientHeight, r = Math.min(2, devicePixelRatio || 1);
    if (!W || !H) return;
    const h = Math.round(H * .84), w = Math.round(h / 1.3), y0 = (H - h) / 2, x0 = v.rtl ? W * .055 : W * .945 - w;
    if (size !== [W, H, r].join()) {
      size = [W, H, r].join();
      canvas.width = Math.round(W * r);
      canvas.height = Math.round(H * r);
      sprite = drawPrint(Math.round(w * r), Math.round(h * r));
    }
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, canvas.width, canvas.height); // in device pixels, so no edge is left uncleared
    c.setTransform(r, 0, 0, r, 0, 0);

    // Where the scan is, and how strongly the print shows.
    const cycle = still.matches ? .45 : time % 7 / 7;
    let line = 1, alpha = 1;
    if (v.mode === 'hide') { line = clamp((cycle - .2) / .5); alpha = clamp(cycle / .08); }
    if (v.mode === 'extract') { line = clamp(cycle / .5); alpha = clamp((1 - cycle) / .1); }
    const scanning = line > 0 && line < 1, edge = y0 + h * line;

    for (let y = CELL / 2, row = 0; y < H; y += CELL, row++) for (let x = CELL / 2, col = 0; x < W; x += CELL, col++) {
      const near = v.rtl ? 1 - x / W : x / W; // dimmer behind the headline
      let glow = covers[v.cover](x / W, y / H) * (.35 + .65 * noise(col, row + Math.floor(time * 1.6 + noise(row, col) * 9))) * (.1 + .3 * near) * (1 + energy * 2);
      if (v.mode === 'hide' && y < edge && line < 1) { // freshly dissolved cells, still warm
        const hit = print((x - x0) / w * 2 - 1, ((y - y0) / h * 2 - 1) * 1.3);
        if (hit) glow += clamp(1 - (edge - y) / (h * .4)) * .8 * alpha;
      }
      if (scanning) glow += clamp(1 - Math.abs(y - edge) / 14) * .3 * near;
      if (glow < .03) continue;
      c.fillStyle = `rgba(${BLUE},${Math.min(1, glow)})`;
      c.fillRect(x - 2.5, y - 2.5, 5, 5);
    }

    const piece = (sx, sy, sw, sh, dx, dy) => c.drawImage(sprite, sx * r, sy * r, sw * r, sh * r, x0 + sx + dx, y0 + sy + dy, sw, sh);
    c.shadowColor = `rgba(${BLUE},.75)`;
    c.shadowBlur = (12 + energy * 24) * r;
    c.globalAlpha = alpha;
    if (v.mode === 'hide' && line < 1) piece(0, h * line, w, h * (1 - line), 0, 0);
    else if (v.mode === 'extract' && line > 0) piece(0, 0, w, h * line, 0, 0);
    c.globalAlpha = 1;
    c.shadowBlur = 0;

    if (scanning) {
      c.shadowColor = `rgb(${BLUE})`;
      c.shadowBlur = 18 * r;
      c.fillStyle = '#dff4ff';
      c.fillRect(x0 - 16, edge - 1, w + 32, 2);
      c.shadowBlur = 0;
    }
    c.strokeStyle = YELLOW; // frame around the evidence
    c.lineWidth = 2;
    const pad = 14, l = x0 - pad, t = Math.max(3, y0 - 10), R = x0 + w + pad, b = Math.min(H - 3, y0 + h + 10);
    for (const [x, y, a, d] of [[l, t, 1, 1], [R, t, -1, 1], [l, b, 1, -1], [R, b, -1, -1]]) {
      c.beginPath();
      c.moveTo(x + a * 18, y); c.lineTo(x, y); c.lineTo(x, y + d * 18);
      c.stroke();
    }
  }

  function frame(stamp) {
    requestAnimationFrame(frame);
    const v = view(), key = [v.mode, v.cover, v.rtl, canvas.clientWidth, canvas.clientHeight].join();
    if (still.matches ? key === shown : stamp - last < 30) return;
    const dt = Math.min(.06, (stamp - last) / 1000);
    last = stamp;
    shown = key;
    if (v.mode !== mode) {
      mode = v.mode;
      time = 0;
    }
    time += dt;
    energy *= Math.exp(-dt * 1.2);
    draw(v);
  }
  requestAnimationFrame(frame);
  return { pulse() { energy = 1; } };
}
