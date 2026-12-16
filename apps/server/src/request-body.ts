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
  const text = await request.text();
  if (text.length > REQUEST_BODY_MAX_BYTES) return null;
  try {
    const parsed = schema.safeParse(JSON.parse(text));
    if (!parsed.success) return null;
    return parsed.data;
  } catch {
    return null;
  }
}
