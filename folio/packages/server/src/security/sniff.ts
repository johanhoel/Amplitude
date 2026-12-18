// File type sniffing (PLAN 13.6 step 2, 14.7): the type comes from the first bytes, with Folio's own table of magic
// numbers, and must agree with the extension. HTML, scripts, SVG and executables are never recognised, so they are
// refused unless a plugin adds a type with its own `sniff` (`media.upload_types`).
import type { MediaKind } from '@folio/shared/hooks';

export interface SniffedType {
  mime: string;
  /** Extensions that may carry this type, lower case without the dot; the first is the canonical one. */
  exts: readonly string[];
  kind: MediaKind;
}

const T = {
  jpeg: { mime: 'image/jpeg', exts: ['jpg', 'jpeg'], kind: 'image' },
  png: { mime: 'image/png', exts: ['png'], kind: 'image' },
  gif: { mime: 'image/gif', exts: ['gif'], kind: 'image' },
  webp: { mime: 'image/webp', exts: ['webp'], kind: 'image' },
  avif: { mime: 'image/avif', exts: ['avif'], kind: 'image' },
  mp4: { mime: 'video/mp4', exts: ['mp4', 'm4v'], kind: 'video' },
  mov: { mime: 'video/quicktime', exts: ['mov'], kind: 'video' },
  webm: { mime: 'video/webm', exts: ['webm'], kind: 'video' },
  mp3: { mime: 'audio/mpeg', exts: ['mp3'], kind: 'audio' },
  m4a: { mime: 'audio/mp4', exts: ['m4a'], kind: 'audio' },
  ogg: { mime: 'audio/ogg', exts: ['ogg', 'oga'], kind: 'audio' },
  ogv: { mime: 'video/ogg', exts: ['ogv', 'ogg'], kind: 'video' },
  wav: { mime: 'audio/wav', exts: ['wav'], kind: 'audio' },
  flac: { mime: 'audio/flac', exts: ['flac'], kind: 'audio' },
  pdf: { mime: 'application/pdf', exts: ['pdf'], kind: 'document' },
  zip: { mime: 'application/zip', exts: ['zip'], kind: 'other' },
  docx: {
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    exts: ['docx'],
    kind: 'document',
  },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', exts: ['xlsx'], kind: 'document' },
  pptx: {
    mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    exts: ['pptx'],
    kind: 'document',
  },
  odt: { mime: 'application/vnd.oasis.opendocument.text', exts: ['odt'], kind: 'document' },
  ods: { mime: 'application/vnd.oasis.opendocument.spreadsheet', exts: ['ods'], kind: 'document' },
  txt: { mime: 'text/plain', exts: ['txt', 'md'], kind: 'document' },
  csv: { mime: 'text/csv', exts: ['csv'], kind: 'document' },
} as const satisfies Record<string, SniffedType>;

function startsWith(buf: Uint8Array, bytes: readonly number[], offset = 0): boolean {
  if (buf.length < offset + bytes.length) return false;
  return bytes.every((b, i) => buf[offset + i] === b);
}

function ascii(buf: Uint8Array, offset: number, length: number): string {
  let s = '';
  for (let i = offset; i < Math.min(buf.length, offset + length); i++) s += String.fromCharCode(buf[i] ?? 0);
  return s;
}

/** The brand of an ISO base media file (`ftyp` box), or null. */
function isoBrand(buf: Uint8Array): string | null {
  return ascii(buf, 4, 4) === 'ftyp' ? ascii(buf, 8, 4) : null;
}

function zipKind(buf: Uint8Array): SniffedType {
  const head = ascii(buf, 0, Math.min(buf.length, 65_536));
  if (head.startsWith('PK\u0003\u0004') && ascii(buf, 30, 8) === 'mimetype') {
    if (head.includes('application/vnd.oasis.opendocument.text')) return T.odt;
    if (head.includes('application/vnd.oasis.opendocument.spreadsheet')) return T.ods;
  }
  if (head.includes('[Content_Types].xml') || /(?:^|[^a-z])(word|xl|ppt)\//.test(head)) {
    if (head.includes('word/')) return T.docx;
    if (head.includes('xl/')) return T.xlsx;
    if (head.includes('ppt/')) return T.pptx;
  }
  return T.zip;
}

/** Text: valid UTF-8, no NUL or other control bytes, and nothing that looks like markup a browser would run. */
function textKind(buf: Uint8Array): boolean {
  const sample = buf.subarray(0, 65_536);
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(sample);
  } catch (_e) {
    // A multi-byte character cut at the sample's end is fine.
    if (sample.length < buf.length) {
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(sample.subarray(0, sample.length - 3));
      } catch (_e2) {
        return false;
      }
    } else return false;
  }
  if (/[\u0000-\u0008\u000e-\u001f]/.test(text)) return false;
  return !/<\s*(?:!doctype|html|head|body|script|svg|iframe|object|embed|\?xml)\b/i.test(text.slice(0, 4096));
}

/** How many bytes of an Ogg file oggType reads: the first pages, which hold every stream's identification header. */
const OGG_HEAD_BYTES = 8192;

/**
 * An Ogg file is video when one of its first pages starts a Theora, VP8 or Dirac stream; otherwise it is audio
 * (Vorbis, Opus, FLAC, Speex). A video's sound track does not make it audio.
 */
function oggType(buf: Uint8Array): SniffedType {
  const head = ascii(buf, 0, OGG_HEAD_BYTES);
  return head.includes('\x80theora') || head.includes('OVP80') || head.includes('BBCD\0') ? T.ogv : T.ogg;
}

/** The type of a file from its first bytes, or null when it is not one Folio accepts as an upload. */
export function sniff(buf: Uint8Array): SniffedType | null {
  if (startsWith(buf, [0xff, 0xd8, 0xff])) return T.jpeg;
  if (startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return T.png;
  if (ascii(buf, 0, 6) === 'GIF87a' || ascii(buf, 0, 6) === 'GIF89a') return T.gif;
  if (ascii(buf, 0, 4) === 'RIFF' && ascii(buf, 8, 4) === 'WEBP') return T.webp;
  if (ascii(buf, 0, 4) === 'RIFF' && ascii(buf, 8, 4) === 'WAVE') return T.wav;
  const brand = isoBrand(buf);
  if (brand !== null) {
    if (brand === 'avif' || brand === 'avis') return T.avif;
    if (brand === 'qt  ') return T.mov;
    if (brand === 'M4A ' || brand === 'M4B ') return T.m4a;
    return T.mp4;
  }
  if (startsWith(buf, [0x1a, 0x45, 0xdf, 0xa3])) return T.webm;
  if (ascii(buf, 0, 3) === 'ID3' || (buf.length > 1 && buf[0] === 0xff && ((buf[1] ?? 0) & 0xe0) === 0xe0)) return T.mp3;
  if (ascii(buf, 0, 4) === 'OggS') return oggType(buf);
  if (ascii(buf, 0, 4) === 'fLaC') return T.flac;
  if (ascii(buf, 0, 5) === '%PDF-') return T.pdf;
  if (startsWith(buf, [0x50, 0x4b, 0x03, 0x04]) || startsWith(buf, [0x50, 0x4b, 0x05, 0x06])) return zipKind(buf);
  if (buf.length > 0 && textKind(buf)) return T.txt;
  return null;
}

/**
 * The type when the first bytes and the extension agree (13.6), else null. Text files may be `.txt`, `.md` or
 * `.csv`; a `.csv` is reported as text/csv.
 */
export function sniffWithExtension(buf: Uint8Array, ext: string): SniffedType | null {
  const e = ext.toLowerCase().replace(/^\./, '');
  const found = sniff(buf);
  if (!found) return null;
  if (found === T.txt && e === 'csv') return T.csv;
  return (found.exts as readonly string[]).includes(e) ? found : null;
}
