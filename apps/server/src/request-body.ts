import type { z } from 'zod';
import { REQUEST_BODY_MAX_BYTES } from './constants';
import { ContentType, HttpHeader } from './enums';

export async function readJsonBody<Schema extends z.ZodType>({
  request,
  schema,
}: {
  request: Request;
  schema: Schema;
}): Promise<z.infer<Schema> | null> {
  const contentType = request.headers.get(HttpHeader.ContentType);
  if (contentType === null || !contentType.startsWith(ContentType.Json)) return null;
  const bounded = await boundedRequestOf({ request, maxBytes: REQUEST_BODY_MAX_BYTES });
  if (bounded === null) return null;
  try {
    const parsed = schema.safeParse(JSON.parse(await bounded.text()));
    if (!parsed.success) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

async function readChunks({
  reader,
  maxBytes,
  received,
  chunks,
}: {
  reader: ReadableStreamDefaultReader<Uint8Array>;
  maxBytes: number;
  received: number;
  chunks: Uint8Array[];
}): Promise<Uint8Array[] | null> {
  const chunk = await reader.read();
  if (chunk.done) return chunks;
  const total = received + chunk.value.byteLength;
  if (total > maxBytes) {
    await reader.cancel();
    return null;
  }
  chunks.push(chunk.value);
  return readChunks({ reader, maxBytes, received: total, chunks });
}

function declaresLengthAboveCap({ request, maxBytes }: { request: Request; maxBytes: number }): boolean {
  const declaredLength = request.headers.get(HttpHeader.ContentLength);
  if (declaredLength === null) return false;
  return Number(declaredLength) > maxBytes;
}

// NB ADR 0007: a declared length above the cap is refused up front; every body, with or without a declared length (HTTP/2 may omit it), is read through a stream that stops at the cap.
export async function boundedRequestOf({ request, maxBytes }: { request: Request; maxBytes: number }): Promise<Request | null> {
  if (request.body === null) return request;
  if (declaresLengthAboveCap({ request, maxBytes })) return null;
  const chunks = await readChunks({ reader: request.body.getReader(), maxBytes, received: 0, chunks: [] });
  if (chunks === null) return null;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      chunks.forEach((chunk) => controller.enqueue(chunk));
      controller.close();
    },
  });
  return new Request(request, { body });
}
