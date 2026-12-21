export enum BoundedBodyStatus {
  Complete = 'Complete',
  Oversized = 'Oversized',
}

export type BoundedBody = { status: BoundedBodyStatus.Complete; text: string } | { status: BoundedBodyStatus.Oversized };

export async function readBoundedText({
  stream,
  maxBytes,
}: {
  stream: ReadableStream<Uint8Array>;
  maxBytes: number;
}): Promise<BoundedBody> {
  const chunks: Uint8Array[] = [];
  const isWithinCap = await readChunks({ reader: stream.getReader(), maxBytes, chunks, byteCount: 0 });
  if (!isWithinCap) return { status: BoundedBodyStatus.Oversized };
  return { status: BoundedBodyStatus.Complete, text: textOf({ chunks }) };
}

async function readChunks({
  reader,
  maxBytes,
  chunks,
  byteCount,
}: {
  reader: ReadableStreamDefaultReader<Uint8Array>;
  maxBytes: number;
  chunks: Uint8Array[];
  byteCount: number;
}): Promise<boolean> {
  const { done, value } = await reader.read();
  if (done) return true;
  const totalBytes = byteCount + value.byteLength;
  if (totalBytes > maxBytes) {
    await reader.cancel();
    return false;
  }
  chunks.push(value);
  return readChunks({ reader, maxBytes, chunks, byteCount: totalBytes });
}

function textOf({ chunks }: { chunks: Uint8Array[] }): string {
  const decoder = new TextDecoder();
  const decoded = chunks.map((chunk) => decoder.decode(chunk, { stream: true }));
  return [...decoded, decoder.decode()].join('');
}
