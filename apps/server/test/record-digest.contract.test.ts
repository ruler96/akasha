import { describe, expect, it } from 'vitest';
import { fakeRecordDigest } from './fake-record-digest';

const ABC_TEXT = 'abc';
const EMPTY_TEXT = '';
const ABC_SHA256 = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const UTF8_ENCODER = new TextEncoder();

describe('fake record digest contract', () => {
  it('digests text and bytes to their SHA-256 hex', async () => {
    expect(await fakeRecordDigest.digestOf({ text: ABC_TEXT })).toBe(ABC_SHA256);
    expect(await fakeRecordDigest.digestOf({ text: EMPTY_TEXT })).toBe(EMPTY_SHA256);
    expect(await fakeRecordDigest.digestOfBytes({ bytes: UTF8_ENCODER.encode(ABC_TEXT) })).toBe(ABC_SHA256);
  });
});
