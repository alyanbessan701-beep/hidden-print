// type byte | name length uint16 | name | data
const TYPES = ['text', 'file', 'bundle', 'share'];

export function pack({ type, name, data }) {
  const nameBytes = new TextEncoder().encode(name);
  if (nameBytes.length > 65535) throw new Error('name-too-long');
  const out = new Uint8Array(3 + nameBytes.length + data.length);
  out[0] = TYPES.indexOf(type);
  new DataView(out.buffer).setUint16(1, nameBytes.length);
  out.set(nameBytes, 3);
  out.set(data, 3 + nameBytes.length);
  return out;
}

export function unpack(bytes) {
  const nameLength = new DataView(bytes.buffer, bytes.byteOffset).getUint16(1);
  return {
    type: TYPES[bytes[0]],
    name: new TextDecoder().decode(bytes.subarray(3, 3 + nameLength)),
    data: bytes.slice(3 + nameLength),
  };
}

/** Several files as one secret. Each file: packed length uint32 | packed file. */
export function bundle(files) {
  const parts = files.map(f => pack({ type: 'file', ...f }));
  const data = new Uint8Array(parts.reduce((n, p) => n + 4 + p.length, 0)), view = new DataView(data.buffer);
  let at = 0;
  for (const p of parts) { view.setUint32(at, p.length); data.set(p, at + 4); at += 4 + p.length; }
  return { type: 'bundle', name: '', data };
}

export function unbundle(data) {
  const files = [], view = new DataView(data.buffer, data.byteOffset);
  for (let at = 0; at < data.length;) {
    const length = view.getUint32(at);
    files.push(unpack(data.subarray(at + 4, at + 4 + length)));
    at += 4 + length;
  }
  return files;
}
