export interface RecordDigestPort {
  digestOf({ text }: { text: string }): Promise<string>;
  digestOfBytes({ bytes }: { bytes: Uint8Array<ArrayBuffer> }): Promise<string>;
}

function sortedKeysOf({ value }: { value: unknown }): unknown {
  if (Array.isArray(value)) return value.map((item: unknown) => sortedKeysOf({ value: item }));
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, sortedKeysOf({ value: (value as Record<string, unknown>)[key] })]),
  );
}

export function canonicalJsonOf({ value }: { value: unknown }): string {
  return JSON.stringify(sortedKeysOf({ value }));
}

export async function recordSha256Of({ record, digest }: { record: unknown; digest: RecordDigestPort }): Promise<string> {
  return digest.digestOf({ text: canonicalJsonOf({ value: record }) });
}
