import { serverRecordDigest } from '../../src/adapters/record-digest';
import { describe, expect, it } from 'vitest';

const ALL_BYTE_VALUES = Array.from({ length: 256 }, (_, code) => String.fromCharCode(code)).join('');
const REPEATED_CHARACTER = 'a';
const REPEATED_COUNT = 10000;

describe('the record digest adapter keeps the content hash of the sources it replaced byte for byte', () => {
  it.each([
    { name: 'empty text', text: '', hash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' },
    { name: 'ASCII', text: 'Hello, akasha! 123', hash: '528ec9f6ec23bfe26925d061e941d757db098786698ad1c2ef583edd91795f9e' },
    {
      name: 'accents',
      text: 'São Paulo, coração ação ñ',
      hash: '930ace8cd6cf09a908659372045611ec8b219b898251a3a50dac66bc9d153d12',
    },
    { name: 'emoji', text: 'ok 🚀👩‍💻 é', hash: '6ba697b507b97c75103bd76123f3d0039cf86ab5480b809cebe71105b6b49bf8' },
    { name: 'every byte value', text: ALL_BYTE_VALUES, hash: '9799e3eb6096a48f515a94324200b7af24251a4131eccf9a2cd65d012a1f5c71' },
    {
      name: 'long text',
      text: REPEATED_CHARACTER.repeat(REPEATED_COUNT),
      hash: '27dd1f61b867b6a0f6e9d8a41c43231de52107e53ae424de8f847b821db4b711',
    },
  ])('matches the hash the previous implementation produced for $name', async ({ text, hash }) => {
    expect(await serverRecordDigest.digestOf({ text })).toBe(hash);
  });
});
