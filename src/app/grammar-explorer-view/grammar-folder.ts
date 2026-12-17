import { GrammarStoreManifest } from '../models/models';

/** A folder of a grammar store as a whole: its files, and the zip file a download of it is. */

/** The live files in a store folder, with the sha256 each has now. */
export function folderFiles(manifest: GrammarStoreManifest | undefined, folder: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [path, entry] of Object.entries(manifest?.files ?? {})) {
    if (path.startsWith(`${folder}/`) && !entry.deleted && entry.sha256) out[path] = entry.sha256;
  }
  return out;
}

/** The folder a grammar's main file or a rule set's config stands for. A liger/ folder is part of
 *  the folder around it. '' for a file at the top of the store. */
export function folderOfGrammar(path: string): string {
  const parts = path.split('/').slice(0, -1);
  if (parts.length > 1 && parts[parts.length - 1] === 'liger') parts.pop();
  return parts.join('/');
}

export function bytesOf(content: { text: string } | { base64: string }): Uint8Array {
  return 'base64' in content ? Uint8Array.from(atob(content.base64), c => c.charCodeAt(0))
    : new TextEncoder().encode(content.text);
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** A zip file of the files, uncompressed: grammars are small, and it needs no library. */
export function zipOf(files: { name: string; bytes: Uint8Array }[], now = new Date()): Blob {
  const time = now.getHours() << 11 | now.getMinutes() << 5 | now.getSeconds() >> 1;
  const date = (now.getFullYear() - 1980) << 9 | (now.getMonth() + 1) << 5 | now.getDate();
  const parts: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;
  for (const { name, bytes } of files) {
    const nameBytes = new TextEncoder().encode(name);
    // What a file's own header and its line in the directory share: version, names in UTF-8, not
    // compressed, time, checksum, sizes.
    const common = record([2, 20], [2, 0x0800], [2, 0], [2, time], [2, date], [4, crc32(bytes)],
      [4, bytes.length], [4, bytes.length], [2, nameBytes.length], [2, 0]);
    const header = [record([4, 0x04034b50]), common, nameBytes, bytes];
    directory.push(record([4, 0x02014b50], [2, 20]), common,
      record([2, 0], [2, 0], [2, 0], [4, 0], [4, offset]), nameBytes);
    parts.push(...header);
    offset += header.reduce((sum, part) => sum + part.length, 0);
  }
  const size = directory.reduce((sum, part) => sum + part.length, 0);
  const end = record([4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, offset], [2, 0]);
  return new Blob([...parts, ...directory, end] as BlobPart[], { type: 'application/zip' });
}

/** Numbers as [bytes, value], little-endian. */
function record(...fields: [2 | 4, number][]): Uint8Array {
  const out = new DataView(new ArrayBuffer(fields.reduce((sum, [bytes]) => sum + bytes, 0)));
  let at = 0;
  for (const [bytes, value] of fields) {
    bytes === 2 ? out.setUint16(at, value, true) : out.setUint32(at, value, true);
    at += bytes;
  }
  return new Uint8Array(out.buffer);
}
