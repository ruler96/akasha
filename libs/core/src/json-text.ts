import { NOT_JSON_MESSAGE } from './constants';

export function parseJson({ text }: { text: string }): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(NOT_JSON_MESSAGE);
  }
}
