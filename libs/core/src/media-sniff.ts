import { isGenericMimeOf, PDF_MIME, TEXT_LAYER_MIME, ZIP_MIME } from './media-extraction';
import { completeUtf8LengthOf } from './text-parts';
import {
  BMP_SIGNATURE,
  GIF_SIGNATURE,
  HTML_SNIFF_BYTES,
  HTML_SNIFF_STARTS,
  ICON_SIGNATURE,
  JPEG_SIGNATURE,
  PDF_SIGNATURE,
  PNG_SIGNATURE,
  RIFF_SIGNATURE,
  WEBP_FORM_OFFSET,
  WEBP_SIGNATURE,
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

const IMAGE_MIME_PREFIX = 'image/';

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

function signatureMimeOf({ bytes }: { bytes: Uint8Array }): string | null {
  if (startsWithBytes({ bytes, signature: PDF_SIGNATURE })) return PDF_MIME;
  if (startsWithBytes({ bytes, signature: ZIP_SIGNATURE })) return ZIP_MIME;
  return null;
}

function genericContentMimeOf({ declaredMime, bytes }: { declaredMime: string; bytes: Uint8Array }): string {
  const sniffedMime = sniffedMimeOf({ bytes });
  if (sniffedMime !== null) return sniffedMime;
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
