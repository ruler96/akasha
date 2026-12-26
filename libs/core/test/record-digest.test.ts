import { describe, expect, it } from 'vitest';
import { canonicalJsonOf, recordSha256Of } from '../src/record-digest';
import type { RecordDigestPort } from '../src/record-digest-port';

const TEXT_DIGEST: RecordDigestPort = { digestOf: async ({ text }) => text, digestOfBytes: async ({ bytes }) => String(bytes.length) };

describe('recordSha256Of', () => {
  it('does not depend on the order of the keys', async () => {
    expect(await recordSha256Of({ record: { id: 1, title: 'Extrato' }, digest: TEXT_DIGEST })).toBe(
      await recordSha256Of({ record: { title: 'Extrato', id: 1 }, digest: TEXT_DIGEST }),
    );
  });

  it('changes when a field changes', async () => {
    expect(await recordSha256Of({ record: { id: 1, title: 'Extrato' }, digest: TEXT_DIGEST })).not.toBe(
      await recordSha256Of({ record: { id: 1, title: 'Extrat0' }, digest: TEXT_DIGEST }),
    );
  });

  it('sorts keys of nested objects and arrays', () => {
    expect(canonicalJsonOf({ value: { b: [{ d: 1, c: 2 }], a: null } })).toBe('{"a":null,"b":[{"c":2,"d":1}]}');
  });
});
