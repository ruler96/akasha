import { ACCESS_TOKEN_PATTERN, BEARER_TOKEN_PATTERN, REDACTED_TEXT, SERVER_DETAIL_MAX_CHARACTERS } from '@akasha/core';

export function detailOf({ text }: { text: string }): string {
  const oneLine = text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(BEARER_TOKEN_PATTERN, REDACTED_TEXT)
    .replace(ACCESS_TOKEN_PATTERN, REDACTED_TEXT);
  return oneLine.slice(0, SERVER_DETAIL_MAX_CHARACTERS);
}
