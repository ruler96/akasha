import { MEDIA_ERROR_REASON_MAX_LENGTH } from './constants';

export function reasonOf({ error }: { error: unknown }): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, MEDIA_ERROR_REASON_MAX_LENGTH);
}
