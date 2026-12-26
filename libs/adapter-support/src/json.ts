import { NOT_JSON_MESSAGE } from '@akasha/core';

export function parseJson({ text }: { text: string }): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(NOT_JSON_MESSAGE);
  }
}
