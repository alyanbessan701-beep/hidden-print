// Sealed data = header (salt 16 | iv 12 | encrypted body length 24) + encrypted body.
// Nothing in it is recognisable without the password.
export const HEADER_SIZE = 52;
export const TAG_SIZE = 16;
const ITERATIONS = 600000;

async function deriveKey(password, salt) {
  const raw = new TextEncoder().encode(password.normalize('NFC'));
  const base = await crypto.subtle.importKey('raw', raw, 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

// The key is unique per salt, so two fixed, different IVs per key are safe.
function bodyIv(iv) {
  const other = iv.slice();
  other[11] ^= 1;
  return other;
}

export async function seal(plain, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: bodyIv(iv) }, key, plain));
  const length = new Uint8Array(8);
  new DataView(length.buffer).setBigUint64(0, BigInt(body.length));
  const header = new Uint8Array(HEADER_SIZE);
  header.set(salt, 0);
  header.set(iv, 16);
  header.set(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, length)), 28);
  return { header, body };
}

/** Returns { key, iv, length }, or null when the password is wrong or this is not a header. */
export async function openHeader(header, password) {
  const salt = header.slice(0, 16), iv = header.slice(16, 28);
  const key = await deriveKey(password, salt);
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, header.slice(28, HEADER_SIZE));
    return { key, iv, length: Number(new DataView(plain).getBigUint64(0)) };
  } catch {
    return null;
  }
}

export async function openBody({ key, iv }, body) {
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bodyIv(iv) }, key, body));
  } catch {
    throw new Error('damaged');
  }
}
