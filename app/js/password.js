const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'; // no look-alikes such as l, 1, o, 0

/** Four groups of four: about 79 bits. */
export function suggestPassword() {
  let out = '';
  while (out.length < 16) {
    const [n] = crypto.getRandomValues(new Uint8Array(1));
    if (n < 248) out += ALPHABET[n % 31]; // 248 = 8 * 31, so every character is equally likely
  }
  return out.match(/.{4}/g).join('-');
}

/** 0 empty, 1 weak, 2 fair, 3 strong. A rough guide only. */
export function strength(password) {
  if (!password) return 0;
  const chars = [...password.toLowerCase()];
  // Repeats and runs such as "aaa" or "1234" add almost nothing.
  const useful = chars.filter((c, i) => !i || Math.abs(c.codePointAt(0) - chars[i - 1].codePointAt(0)) > 1).length;
  const pool = (/\p{Ll}|\p{Lo}/u.test(password) ? 26 : 0) + (/\p{Lu}/u.test(password) ? 26 : 0)
    + (/\p{N}/u.test(password) ? 10 : 0) + (/[^\p{L}\p{N}]/u.test(password) ? 20 : 0);
  const bits = Math.min(useful, new Set(chars).size * 2) * Math.log2(pool || 1);
  const common = /pass|qwerty|admin|love|1234|0000|كلمة|باسورد/i.test(password);
  return common || bits < 45 ? 1 : bits < 65 ? 2 : 3;
}
