import { createHash } from 'node:crypto';

export function contentHashOf({ text }: { text: string }): string {
  return createHash('sha256').update(text).digest('hex');
}
