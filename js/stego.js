import { HEADER_SIZE, TAG_SIZE, seal, openHeader, openBody } from './crypto.js';
import { pack, unpack } from './payload.js';
import { capacityBytes, writeBits, readBits } from './pixels.js';
import { writePhoto, openPhoto } from './photo.js';
import { hideInZip, bodyEnd } from './zip.js';
import { wrapTail, findTail } from './wrap.js';
import { encodePng, decodePng } from './png.js';

/** Bytes a secret { type, name, data } takes once encrypted. */
export const sealedSize = ({ name, data }) =>
  HEADER_SIZE + TAG_SIZE + 3 + new TextEncoder().encode(name).length + data.length;

/** Changes image.data in place and returns PNG bytes. */
export async function hideInImage(image, secret, password) {
  if (sealedSize(secret) > capacityBytes(image.width, image.height)) throw new Error('too-big');
  const { header, body } = await seal(pack(secret), password);
  writeBits(image.data, header);
  writeBits(image.data, body, HEADER_SIZE);
  return encodePng(image);
}

/** What to write before data added to the end of a file: MP4 and WebM get a proper "skip this" block. */
function skipMark(start, length) {
  const view = new DataView(new ArrayBuffer(start.length >= 12 ? 12 : 0));
  if (!view.byteLength) return new Uint8Array(0);
  const head = new DataView(start.buffer, start.byteOffset);
  if (head.getUint32(4) === 0x66747970) { // "ftyp": MP4, MOV, M4A
    view.setUint32(0, length + 8);
    view.setUint32(4, 0x66726565); // "free"
    return new Uint8Array(view.buffer, 0, 8);
  }
  if (head.getUint32(0) === 0x1a45dfa3) { // WebM, MKV: a Void element with an 8-byte length
    view.setUint8(0, 0xec);
    view.setBigUint64(1, (1n << 56n) | BigInt(length));
    return new Uint8Array(view.buffer, 0, 9);
  }
  return new Uint8Array(0);
}

/** Adds sealed data after the end of cover (a Blob). The header goes last so it can be found from the end. */
async function addTail(cover, header, body) {
  const parts = await wrapTail(cover, header, body) || [skipMark(await startOf(cover), body.length + HEADER_SIZE), body, header];
  return new Blob([cover, ...parts]);
}

export async function hideInFile(cover, secret, password) {
  const { header, body } = await seal(pack(secret), password);
  return hideInZip(cover, header, body) || new Uint8Array(await (await addTail(new Blob([cover]), header, body)).arrayBuffer());
}

const IN_MEMORY = 300 * 1024 * 1024;
const startOf = async blob => new Uint8Array(await blob.slice(0, 12).arrayBuffer());
const isZip = start => start[0] === 0x50 && start[1] === 0x4b;
const isPng = start => start[0] === 0x89 && start[1] === 0x50;
async function whole(blob) {
  if (blob.size > IN_MEMORY) throw new Error('too-large');
  return new Uint8Array(await blob.arrayBuffer());
}

/** Like hideInFile for a Blob of any size: a long video is never read into memory. */
export async function hideInBlob(cover, secret, password) {
  const start = await startOf(cover);
  if (isZip(start)) return new Blob([await hideInFile(await whole(cover), secret, password)]);
  const { header, body } = await seal(pack(secret), password);
  return addTail(cover, header, body);
}

/** Like extract, for a Blob of any size. */
export async function extractBlob(blob, password) {
  const start = await startOf(blob), end = blob.size - HEADER_SIZE;
  if (isZip(start) || isPng(start)) return extract(await whole(blob), password);
  const tail = await findTail(blob), inside = tail && await openHeader(tail.header, password);
  if (inside) {
    const body = await tail.body(inside.length);
    if (!body) throw new Error('damaged');
    return unpack(await openBody(inside, body));
  }
  if (end < 0) return null;
  const opened = await openHeader(new Uint8Array(await blob.slice(end).arrayBuffer()), password);
  if (!opened) return null;
  if (opened.length > end) throw new Error('damaged');
  return unpack(await openBody(opened, await blob.slice(end - opened.length, end).arrayBuffer()));
}

/** Returns the secret, or null when nothing opens with this password. Throws 'damaged'. */
export async function extract(bytes, password) {
  if (!isZip(bytes) && !isPng(bytes)) return extractBlob(new Blob([bytes]), password);
  // The tail comes first: hiding in pixels rewrites the file, so a tail is always newer.
  if (bytes.length >= HEADER_SIZE) {
    const opened = await openHeader(bytes.subarray(bytes.length - HEADER_SIZE), password);
    if (opened) {
      const end = bodyEnd(bytes, HEADER_SIZE);
      if (opened.length > end) throw new Error('damaged');
      return unpack(await openBody(opened, bytes.slice(end - opened.length, end)));
    }
  }
  const image = await decodePng(bytes);
  if (!image) return null;
  const room = capacityBytes(image.width, image.height);
  if (room < HEADER_SIZE) return null;
  const opened = await openHeader(readBits(image.data, 0, HEADER_SIZE), password);
  if (!opened) return null;
  if (opened.length > room - HEADER_SIZE) throw new Error('damaged');
  return unpack(await openBody(opened, readBits(image.data, HEADER_SIZE, opened.length)));
}

/** Seals the secret once. write(image, share) hides it in place, for the caller to save as a JPEG;
 *  check(image) is true when a copy of that JPEG still holds it. */
export async function sealForPhoto(secret, password) {
  const { header, body } = await seal(pack(secret), password);
  const same = (a, b) => a && a.every((v, i) => v === b[i]);
  return {
    write: (image, share) => writePhoto(image, header, body, share),
    check(copy) {
      const photo = openPhoto(copy);
      return !!photo && same(photo.header(), header) && same(photo.body(body.length), body);
    },
  };
}

/** image: the picture at its photoSize(). Returns the secret or null. Throws 'damaged'. */
export async function extractPhoto(image, password) {
  const photo = openPhoto(image), opened = photo && await openHeader(photo.header(), password);
  if (!opened) return null;
  const body = photo.body(opened.length);
  if (!body) throw new Error('damaged');
  return unpack(await openBody(opened, body));
}
