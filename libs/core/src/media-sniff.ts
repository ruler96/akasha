import { isGenericMimeOf, PDF_MIME, TEXT_LAYER_MIME, unsupportedReasonOf, ZIP_MIME } from './media-extraction';
import { completeUtf8LengthOf } from './text-parts';
import {
  BMP_SIGNATURE,
  CAFEBABE_HEADER_BYTES,
  CAFEBABE_SIGNATURE,
  CAFEBABE_WORD_OFFSET,
  GIF_SIGNATURE,
  JAVA_CLASS_MIN_MAJOR_VERSION,
  MACH_O_MAX_ARCHITECTURES,
  MEDIA_PROGRAM_NO_TEXT_REASON,
  HTML_SNIFF_BYTES,
  HTML_SNIFF_STARTS,
  ICON_SIGNATURE,
  ISO_BRAND_LENGTH,
  ISO_BRAND_OFFSET,
  ISO_TYPE_OFFSET,
  ISO_TYPE_TEXT,
  JPEG_SIGNATURE,
  MEDIA_DETECTED_SUFFIX,
  MEDIA_UNKNOWN_BINARY_HEAD_BYTES,
  MEDIA_UNKNOWN_BINARY_REASON,
  OOXML_CONTENT_TYPES_PART,
  OOXML_SHEET_PREFIX,
  OOXML_SLIDE_PREFIX,
  OOXML_WORD_PREFIX,
  OPEN_TYPE_SIGNATURE,
  PDF_SIGNATURE,
  PNG_SIGNATURE,
  RIFF_SIGNATURE,
  SQLITE_SIGNATURE,
  TRUE_TYPE_SIGNATURE,
  WEBP_FORM_OFFSET,
  WEBP_SIGNATURE,
  WOFF2_SIGNATURE,
  WOFF_SIGNATURE,
  ZIP_SIGNATURE,
} from './constants';

export enum SniffedMime {
  Png = 'image/png',
  Jpeg = 'image/jpeg',
  Webp = 'image/webp',
  Gif = 'image/gif',
  Bmp = 'image/bmp',
  Icon = 'image/x-icon',
  Html = 'text/html',
}

export const IMAGE_MIME_PREFIX = 'image/';

function asciiOf({ text }: { text: string }): number[] {
  return [...text].map((character) => character.charCodeAt(0));
}

function startsWithBytes({ bytes, signature }: { bytes: Uint8Array; signature: number[] }): boolean {
  return signature.every((byte, index) => bytes[index] === byte);
}

function startsWithText({ bytes, text }: { bytes: Uint8Array; text: string }): boolean {
  return startsWithBytes({ bytes, signature: asciiOf({ text }) });
}

function isHtml({ bytes }: { bytes: Uint8Array }): boolean {
  const head = new TextDecoder().decode(bytes.subarray(0, HTML_SNIFF_BYTES)).trimStart().toLowerCase();
  return HTML_SNIFF_STARTS.some((start) => head.startsWith(start));
}

export function sniffedMimeOf({ bytes }: { bytes: Uint8Array }): SniffedMime | null {
  if (startsWithBytes({ bytes, signature: PNG_SIGNATURE })) return SniffedMime.Png;
  if (startsWithBytes({ bytes, signature: JPEG_SIGNATURE })) return SniffedMime.Jpeg;
  if (
    startsWithText({ bytes, text: RIFF_SIGNATURE }) &&
    startsWithText({ bytes: bytes.subarray(WEBP_FORM_OFFSET), text: WEBP_SIGNATURE })
  ) {
    return SniffedMime.Webp;
  }
  if (startsWithText({ bytes, text: GIF_SIGNATURE })) return SniffedMime.Gif;
  if (startsWithText({ bytes, text: BMP_SIGNATURE })) return SniffedMime.Bmp;
  if (startsWithBytes({ bytes, signature: ICON_SIGNATURE })) return SniffedMime.Icon;
  if (isHtml({ bytes })) return SniffedMime.Html;
  return null;
}

export enum SniffedKind {
  Text = 'text',
  Binary = 'binary',
}

function isUtf8({ bytes }: { bytes: Uint8Array }): boolean {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

export function unrecognizedKindOf({ bytes }: { bytes: Uint8Array }): SniffedKind | null {
  if (sniffedMimeOf({ bytes }) !== null) return null;
  return isUtf8({ bytes: bytes.subarray(0, completeUtf8LengthOf({ bytes })) }) ? SniffedKind.Text : SniffedKind.Binary;
}

export enum IdentifiedMime {
  Woff2 = 'font/woff2',
  Woff = 'font/woff',
  TrueType = 'font/ttf',
  OpenType = 'font/otf',
  Sqlite = 'application/vnd.sqlite3',
  Mp4 = 'video/mp4',
  Quicktime = 'video/quicktime',
  Heic = 'image/heic',
  Avif = 'image/avif',
  Docx = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  Xlsx = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  Pptx = 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  MachO = 'application/x-mach-binary',
  JavaClass = 'application/java-vm',
}

const PROGRAM_MIMES: string[] = [IdentifiedMime.MachO, IdentifiedMime.JavaClass];

const ISO_BRAND_MIMES = new Map<string, IdentifiedMime>([
  ['qt  ', IdentifiedMime.Quicktime],
  ['heic', IdentifiedMime.Heic],
  ['heix', IdentifiedMime.Heic],
  ['mif1', IdentifiedMime.Heic],
  ['avif', IdentifiedMime.Avif],
  ['isom', IdentifiedMime.Mp4],
  ['iso2', IdentifiedMime.Mp4],
  ['mp41', IdentifiedMime.Mp4],
  ['mp42', IdentifiedMime.Mp4],
  ['M4V ', IdentifiedMime.Mp4],
]);

function textAt({ bytes, offset, length }: { bytes: Uint8Array; offset: number; length: number }): string {
  return new TextDecoder('latin1').decode(bytes.subarray(offset, offset + length));
}

function ooxmlMimeOf({ bytes }: { bytes: Uint8Array }): IdentifiedMime | null {
  const text = textAt({ bytes, offset: 0, length: bytes.length });
  if (!text.includes(OOXML_CONTENT_TYPES_PART)) return null;
  if (text.includes(OOXML_WORD_PREFIX)) return IdentifiedMime.Docx;
  if (text.includes(OOXML_SHEET_PREFIX)) return IdentifiedMime.Xlsx;
  if (text.includes(OOXML_SLIDE_PREFIX)) return IdentifiedMime.Pptx;
  return null;
}

function cafebabeMimeOf({ bytes }: { bytes: Uint8Array }): IdentifiedMime | null {
  if (bytes.length < CAFEBABE_HEADER_BYTES) return null;
  const word = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint16(CAFEBABE_WORD_OFFSET);
  if (word <= MACH_O_MAX_ARCHITECTURES) return IdentifiedMime.MachO;
  if (word >= JAVA_CLASS_MIN_MAJOR_VERSION) return IdentifiedMime.JavaClass;
  return null;
}

function isoMimeOf({ bytes }: { bytes: Uint8Array }): IdentifiedMime | null {
  if (textAt({ bytes, offset: ISO_TYPE_OFFSET, length: ISO_TYPE_TEXT.length }) !== ISO_TYPE_TEXT) return null;
  const brandMime = ISO_BRAND_MIMES.get(textAt({ bytes, offset: ISO_BRAND_OFFSET, length: ISO_BRAND_LENGTH }));
  if (brandMime === undefined) return null;
  return brandMime;
}

export function identifiedMimeOf({ bytes }: { bytes: Uint8Array }): IdentifiedMime | null {
  if (startsWithText({ bytes, text: WOFF2_SIGNATURE })) return IdentifiedMime.Woff2;
  if (startsWithText({ bytes, text: WOFF_SIGNATURE })) return IdentifiedMime.Woff;
  if (startsWithBytes({ bytes, signature: TRUE_TYPE_SIGNATURE })) return IdentifiedMime.TrueType;
  if (startsWithText({ bytes, text: OPEN_TYPE_SIGNATURE })) return IdentifiedMime.OpenType;
  if (startsWithText({ bytes, text: SQLITE_SIGNATURE })) return IdentifiedMime.Sqlite;
  if (startsWithBytes({ bytes, signature: ZIP_SIGNATURE })) return ooxmlMimeOf({ bytes });
  if (startsWithBytes({ bytes, signature: CAFEBABE_SIGNATURE })) return cafebabeMimeOf({ bytes });
  return isoMimeOf({ bytes });
}

export function unrecognizedMediaReasonOf({ mime, bytes }: { mime: string; bytes: Uint8Array }): string {
  if (isGenericMimeOf({ mime })) {
    const headHex = [...bytes.subarray(0, MEDIA_UNKNOWN_BINARY_HEAD_BYTES)].map((byte) => byte.toString(16).padStart(2, '0')).join(' ');
    return `${MEDIA_UNKNOWN_BINARY_REASON} (first bytes: ${headHex} …)`;
  }
  if (PROGRAM_MIMES.includes(mime)) return `not supported: ${mime}, ${MEDIA_PROGRAM_NO_TEXT_REASON}${MEDIA_DETECTED_SUFFIX}`;
  return `${unsupportedReasonOf({ mime })}${MEDIA_DETECTED_SUFFIX}`;
}

function signatureMimeOf({ bytes }: { bytes: Uint8Array }): string | null {
  if (startsWithBytes({ bytes, signature: PDF_SIGNATURE })) return PDF_MIME;
  if (startsWithBytes({ bytes, signature: ZIP_SIGNATURE })) return ZIP_MIME;
  return null;
}

function genericContentMimeOf({ declaredMime, bytes }: { declaredMime: string; bytes: Uint8Array }): string {
  const sniffedMime = sniffedMimeOf({ bytes });
  if (sniffedMime !== null) return sniffedMime;
  const identifiedMime = identifiedMimeOf({ bytes });
  if (identifiedMime !== null) return identifiedMime;
  const signedMime = signatureMimeOf({ bytes });
  if (signedMime !== null) return signedMime;
  return unrecognizedKindOf({ bytes }) === SniffedKind.Text ? TEXT_LAYER_MIME : declaredMime;
}

export function contentMimeOf({ declaredMime, bytes }: { declaredMime: string; bytes: Uint8Array }): string {
  if (isGenericMimeOf({ mime: declaredMime })) return genericContentMimeOf({ declaredMime, bytes });
  const sniffedMime = sniffedMimeOf({ bytes });
  if (sniffedMime === null) return declaredMime;
  if (sniffedMime === SniffedMime.Html) return sniffedMime;
  if (declaredMime.toLowerCase().startsWith(IMAGE_MIME_PREFIX)) return sniffedMime;
  return declaredMime;
}
