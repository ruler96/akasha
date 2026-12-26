import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contentMimeOf, unrecognizedMediaReasonOf } from '@akasha/core';

describe('identifiedMimeOf real files of a common binary type', () => {
  const FIXTURE_DIRECTORY = new URL('../../test/fixtures/sniff/', import.meta.url);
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
    const bytes = new Uint8Array(readFileSync(new URL('sample.sqlite', FIXTURE_DIRECTORY)));
    expect(contentMimeOf({ declaredMime: 'application/octet-stream', bytes })).toBe('application/vnd.sqlite3');
  });

  it('names the detected type of an unsupported file in its reason', () => {
    const bytes = new Uint8Array(readFileSync(new URL('sample.woff2', FIXTURE_DIRECTORY)));
    expect(unrecognizedMediaReasonOf({ mime: 'font/woff2', bytes })).toBe(
      'not supported: font/woff2, the font has no text to index (detected)',
    );
  });
});
