import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { contentMimeOf, SniffedKind, sniffedMimeOf, unrecognizedKindOf, unrecognizedMediaReasonOf } from './media-sniff';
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

describe('unrecognizedKindOf', () => {
  it('answers text for UTF-8 bytes that match no image format', () => {
    expect(unrecognizedKindOf({ bytes: bytesOf('plain words') })).toBe(SniffedKind.Text);
  });

  it('answers binary for bytes that are not UTF-8 and match no image format', () => {
    expect(unrecognizedKindOf({ bytes: new Uint8Array([0x00, 0xfe, 0xc3, 0x28]) })).toBe(SniffedKind.Binary);
  });

  it('answers null for bytes that match a known format', () => {
    expect(unrecognizedKindOf({ bytes: PNG_BYTES })).toBeNull();
  });
});

describe('contentMimeOf', () => {
  it('reads an HTML page declared as a JPEG as HTML', () => {
    const mime = contentMimeOf({ declaredMime: 'image/jpeg', bytes: bytesOf('<HTML><HEAD>') });
    expect(mime).toBe('text/html');
    expect(mediaKindOf({ mime })).toBe(MediaKind.Document);
  });

  it('reads a WebP image declared as a JPEG as WebP', () => {
    expect(contentMimeOf({ declaredMime: 'image/jpeg', bytes: WEBP_BYTES })).toBe('image/webp');
  });

  it('keeps the declared mime when the bytes are not recognised', () => {
    expect(contentMimeOf({ declaredMime: 'image/jpeg', bytes: bytesOf('plain words') })).toBe('image/jpeg');
  });

  it('keeps a declared text mime when the bytes look like a JPEG', () => {
    expect(contentMimeOf({ declaredMime: 'text/plain', bytes: JPEG_BYTES })).toBe('text/plain');
  });

  it('reads a PDF or a zip declared as application/octet-stream by its signature', () => {
    expect(contentMimeOf({ declaredMime: 'application/octet-stream', bytes: bytesOf('%PDF-1.7\n') })).toBe('application/pdf');
    expect(contentMimeOf({ declaredMime: 'application/octet-stream', bytes: new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0]) })).toBe(
      'application/zip',
    );
  });

  it('reads UTF-8 text declared as application/octet-stream as plain text, even when the head cuts a character', () => {
    expect(contentMimeOf({ declaredMime: 'application/octet-stream', bytes: bytesOf('extrato ação') })).toBe('text/plain');
    expect(contentMimeOf({ declaredMime: 'application/octet-stream', bytes: bytesOf('extrato ação').subarray(0, 10) })).toBe('text/plain');
  });

  it('keeps application/octet-stream for binary bytes with no known signature', () => {
    expect(contentMimeOf({ declaredMime: 'application/octet-stream', bytes: new Uint8Array([0, 159, 146, 150, 0, 1]) })).toBe(
      'application/octet-stream',
    );
  });
});

describe('identifiedMimeOf real files of a common binary type', () => {
  const FIXTURE_DIRECTORY = new URL('./fixtures/sniff/', import.meta.url);
  const UNKNOWN_BYTES = new Uint8Array([0x1f, 0x8b, 0x08, 0x00, 0x01, 0x02, 0x03, 0x04]);
  it.each([
    ['sample.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    ['sample.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    ['sample.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
    ['sample.woff2', 'font/woff2'],
    ['sample.woff', 'font/woff'],
    ['sample.ttf', 'font/ttf'],
    ['sample.otf', 'font/otf'],
    ['sample.mp4', 'video/mp4'],
    ['sample.mov', 'video/quicktime'],
    ['sample.heic', 'image/heic'],
  ])('identifies %s from its real bytes as %s', (fileName, mime) => {
    const bytes = new Uint8Array(readFileSync(new URL(fileName, FIXTURE_DIRECTORY)));
    expect(contentMimeOf({ declaredMime: 'application/octet-stream', bytes })).toBe(mime);
  });

  it('identifies a sqlite database created by sqlite from its real bytes', () => {
    const directory = mkdtempSync(join(tmpdir(), 'sniff-sqlite-'));
    const databasePath = join(directory, 'sample.sqlite');
    const database = new DatabaseSync(databasePath);
    database.exec('create table t(x); insert into t values(1);');
    database.close();
    const bytes = new Uint8Array(readFileSync(databasePath));
    rmSync(directory, { recursive: true, force: true });
    expect(contentMimeOf({ declaredMime: 'application/octet-stream', bytes })).toBe('application/vnd.sqlite3');
  });

  it('names the detected type of an unsupported file in its reason', () => {
    const bytes = new Uint8Array(readFileSync(new URL('sample.woff2', FIXTURE_DIRECTORY)));
    expect(unrecognizedMediaReasonOf({ mime: 'font/woff2', bytes })).toBe(
      'not supported: font/woff2, the font has no text to index (detected)',
    );
  });

  it('says the first bytes of content it cannot name', () => {
    expect(unrecognizedMediaReasonOf({ mime: 'application/octet-stream', bytes: UNKNOWN_BYTES })).toBe(
      'unknown binary content (first bytes: 1f 8b 08 00 …)',
    );
  });
});

describe('a compiled program is named from its header bytes', () => {
  const MACH_O_UNIVERSAL_BYTES = new Uint8Array([0xca, 0xfe, 0xba, 0xbe, 0x00, 0x00, 0x00, 0x02, 0x00, 0x00, 0x00, 0x00]);
  const JAVA_CLASS_BYTES = new Uint8Array([0xca, 0xfe, 0xba, 0xbe, 0x00, 0x00, 0x00, 0x41, 0x00, 0x00, 0x00, 0x00]);

  it('identifies a universal Mach-O binary by its architecture count', () => {
    expect(contentMimeOf({ declaredMime: 'application/octet-stream', bytes: MACH_O_UNIVERSAL_BYTES })).toBe('application/x-mach-binary');
  });

  it('identifies a Java class by its major version', () => {
    expect(contentMimeOf({ declaredMime: 'application/octet-stream', bytes: JAVA_CLASS_BYTES })).toBe('application/java-vm');
  });

  it('says a program has no text to index, and names the detected type', () => {
    expect(unrecognizedMediaReasonOf({ mime: 'application/x-mach-binary', bytes: MACH_O_UNIVERSAL_BYTES })).toBe(
      'not supported: application/x-mach-binary, a program has no text to index (detected)',
    );
  });
});
