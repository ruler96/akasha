import { describe, expect, it } from 'vitest';
import { base64UrlOf, bytesOfBase64Url, utf8OfBase64Url } from '../src/base64-url';

describe('base64 url', () => {
  it('encodes bytes without padding and with the url alphabet', () => {
    expect(base64UrlOf({ bytes: new TextEncoder().encode('hello') })).toBe('aGVsbG8');
    expect(base64UrlOf({ bytes: Uint8Array.from([0xfb, 0xff]) })).toBe('-_8');
  });

  it('decodes bytes and utf8 text from the url alphabet', () => {
    expect(bytesOfBase64Url({ text: 'aGVsbG8' })).toEqual(new TextEncoder().encode('hello'));
    expect(bytesOfBase64Url({ text: '-_8' })).toEqual(Uint8Array.from([0xfb, 0xff]));
    expect(utf8OfBase64Url({ text: 'aGVsbG8' })).toBe('hello');
  });

  it('round-trips random bytes', () => {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    expect(bytesOfBase64Url({ text: base64UrlOf({ bytes }) })).toEqual(bytes);
  });
});
