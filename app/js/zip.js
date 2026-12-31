// Word and Excel reject files with loose data after or inside the ZIP, so ZIP-based covers get:
//   up to 64 KB          -> all of it as the ZIP comment
//   larger, Office file  -> body as a proper stored part, header as the comment
//   larger, other ZIP    -> body in the unlisted space before the directory, header as the comment
import { concat, crc32 } from './png.js';
const EOCD = 22;

function directoryEnd(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < EOCD || view.getUint32(0) !== 0x504b0304) return null;
  for (let at = bytes.length - EOCD; at >= Math.max(0, bytes.length - EOCD - 65535); at--) {
    if (view.getUint32(at) !== 0x504b0506 || at + EOCD + view.getUint16(at + 20, true) !== bytes.length) continue;
    const size = view.getUint32(at + 12, true), offset = view.getUint32(at + 16, true);
    // ZIP64 and unusual layouts are left alone
    return offset + size === at ? { at, offset, size, count: view.getUint16(at + 10, true) } : null;
  }
  return null;
}

// The .xml ending gives the part a type every Office file already declares. Nothing refers to it, so it is ignored.
function storedPart(name, body, offset) {
  const nameBytes = new TextEncoder().encode(name);
  const local = new Uint8Array(30 + nameBytes.length), entry = new Uint8Array(46 + nameBytes.length);
  const l = new DataView(local.buffer), e = new DataView(entry.buffer), crc = crc32(body);
  l.setUint32(0, 0x504b0304);
  e.setUint32(0, 0x504b0102);
  e.setUint16(4, 20, true);
  for (const [view, at] of [[l, 4], [e, 6]]) { // the same fields sit in both records
    view.setUint16(at, 20, true);
    view.setUint16(at + 8, 0x21, true); // 1 January 1980, as Office writes
    view.setUint32(at + 10, crc, true);
    view.setUint32(at + 14, body.length, true);
    view.setUint32(at + 18, body.length, true);
    view.setUint16(at + 22, nameBytes.length, true);
  }
  e.setUint32(42, offset, true);
  local.set(nameBytes, 30);
  entry.set(nameBytes, 46);
  return { local, entry };
}

/** Returns the new file, or null when the cover is not a plain ZIP. */
export function hideInZip(cover, header, body) {
  const end = directoryEnd(cover);
  if (!end) return null;
  const tail = cover.slice(end.at, end.at + EOCD), view = new DataView(tail.buffer);
  const files = cover.subarray(0, end.offset), directory = cover.subarray(end.offset, end.at);
  const small = body.length + header.length <= 65535;
  view.setUint16(20, header.length + (small ? body.length : 0), true);
  if (small) return concat([files, directory, tail, body, header]);

  const none = new Uint8Array(0);
  const isOffice = new TextDecoder('latin1').decode(directory).includes('[Content_Types].xml');
  const { local, entry } = isOffice
    ? storedPart(`docProps/part${end.count}.xml`, body, end.offset) : { local: none, entry: none };
  if (isOffice) {
    view.setUint16(8, end.count + 1, true);
    view.setUint16(10, end.count + 1, true);
    view.setUint32(12, end.size + entry.length, true);
  }
  view.setUint32(16, end.offset + local.length + body.length, true);
  return concat([files, local, body, directory, entry, tail, header]);
}

/** Where the hidden body ends: before the directory in a ZIP whose comment is only our header, else before the header. */
export function bodyEnd(bytes, headerSize) {
  const end = directoryEnd(bytes);
  return end && end.at + EOCD + headerSize === bytes.length ? end.offset : bytes.length - headerSize;
}
