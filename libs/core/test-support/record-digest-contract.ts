import { expect, it } from 'vitest';
import type { RecordDigestPort } from '../src/record-digest-port';

const EMPTY_TEXT = '';
const ABC_TEXT = 'abc';
const MULTIBYTE_TEXT = 'ação, ✓ 日本';
const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const ABC_SHA256 = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
const MULTIBYTE_SHA256 = 'a904d8f597b30357f87d2899f8686b7ea90fb71079347d7da2fac2bf08c70417';
const UTF8_ENCODER = new TextEncoder();

export function describeRecordDigestContract({ name, createDigest }: { name: string; createDigest: () => RecordDigestPort }): void {
  it(`${name} digests text to its SHA-256 hex`, async () => {
    const digest = createDigest();
    expect(await digest.digestOf({ text: EMPTY_TEXT })).toBe(EMPTY_SHA256);
    expect(await digest.digestOf({ text: ABC_TEXT })).toBe(ABC_SHA256);
    expect(await digest.digestOf({ text: MULTIBYTE_TEXT })).toBe(MULTIBYTE_SHA256);
  });

  it(`${name} digests bytes to the hash of their UTF-8 text`, async () => {
    const digest = createDigest();
    expect(await digest.digestOfBytes({ bytes: UTF8_ENCODER.encode(MULTIBYTE_TEXT) })).toBe(MULTIBYTE_SHA256);
    expect(await digest.digestOfBytes({ bytes: UTF8_ENCODER.encode(ABC_TEXT) })).toBe(ABC_SHA256);
  });

  it(`${name} gives different hashes for different input`, async () => {
    const digest = createDigest();
    expect(await digest.digestOf({ text: ABC_TEXT })).not.toBe(await digest.digestOf({ text: EMPTY_TEXT }));
  });
}
