// The logo: a fingerprint whose core is a keyhole. Used by the page's scene and by tools/make-icons.js.
const TOP = -.1;
/** u is -1..1 across, v is -1.3..1.3 down. Returns 2 on the keyhole, 1 on a ridge, 0 elsewhere. */
export function print(u, v, step = .17, start = .34) {
  if (Math.hypot(u, v + .16) < .165 || (v > -.1 && v < .36 && Math.abs(u) < .06 + (v + .1) * .24)) return 2;
  if (u * u + v * v / 1.69 > 1) return 0;
  const y = v - TOP, d = Math.hypot(u, y / (y < 0 ? 1.12 : 2.1)), angle = Math.atan2(u, -y) / (2 * Math.PI);
  if (d < start) return 0;
  const turn = (d + .012 * Math.sin(angle * 31)) / step + angle, ring = Math.floor(turn); // a spiral, like a real whorl
  if (Math.sin(angle * 13 + ring * 2.7) > .955) return 0; // breaks in the ridges
  return Math.abs(turn - ring - .5) < .29 ? 1 : 0;
}
