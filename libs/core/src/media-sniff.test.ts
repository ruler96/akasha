import { describe, expect, it } from 'vitest';
import { contentMimeOf, sniffedMimeOf } from './media-sniff';
import { MediaKind, mediaKindOf } from './media-extraction';

const encoder = new TextEncoder();
const bytesOf = (text: string): Uint8Array => encoder.encode(text);
const WEBP_BYTES = new Uint8Array([...bytesOf('RIFF'), 0, 0, 0, 0, ...bytesOf('WEBPVP8 ')]);
const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

describe('sniffedMimeOf', () => {
  it.each([
    ['JPEG', JPEG_BYTES, 'image/jpeg'],
    ['PNG', PNG_BYTES, 'image/png'],
    ['WebP', WEBP_BYTES, 'image/webp'],
    ['GIF', bytesOf('GIF89a...'), 'image/gif'],
    ['BMP', bytesOf('BM\u0000\u0000'), 'image/bmp'],
    ['ICO', new Uint8Array([0, 0, 1, 0, 1, 0]), 'image/x-icon'],
    ['an HTML document with a doctype', bytesOf('  <!DOCTYPE html>\n<html>'), 'text/html'],
    ['an HTML document in upper case', bytesOf('<HTML><HEAD>'), 'text/html'],
  ])('recognises %s', (_name, bytes, mime) => {
    expect(sniffedMimeOf({ bytes })).toBe(mime);
  });

  it('answers null for bytes it does not know', () => {
    expect(sniffedMimeOf({ bytes: bytesOf('plain words') })).toBeNull();
  });
});

describe('contentMimeOf', () => {
  it('reads an HTML page declared as a JPEG as HTML', () => {
    const mime = contentMimeOf({ declaredMime: 'image/jpeg', sniffedMime: 'text/html' });
    expect(mime).toBe('text/html');
    expect(mediaKindOf({ mime })).toBe(MediaKind.Document);
  });

  it('keeps the declared mime when the bytes are a real image of the declared kind', () => {
    expect(contentMimeOf({ declaredMime: 'image/png', sniffedMime: 'image/png' })).toBe('image/png');
  });

  it('keeps the declared mime when the bytes are not recognised', () => {
    expect(contentMimeOf({ declaredMime: 'image/jpeg', sniffedMime: null })).toBe('image/jpeg');
  });
});
