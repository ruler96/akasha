import { HIGH_SURROGATE_PATTERN, TEXT_LINE_BREAK, TEXT_MAX_LENGTH, TEXT_PART_LABEL, TEXT_PART_OF_LABEL } from './constants';

export type TextPart = { part: string; rest: string };

export function cutTextPartOf({ text, isLast }: { text: string; isLast: boolean }): TextPart | null {
  if (text === '') return null;
  if (text.length <= TEXT_MAX_LENGTH) return isLast ? { part: text, rest: '' } : null;
  const head = text.slice(0, TEXT_MAX_LENGTH);
  const lineBreakAt = head.lastIndexOf(TEXT_LINE_BREAK);
  if (lineBreakAt > 0) return { part: text.slice(0, lineBreakAt), rest: text.slice(lineBreakAt + TEXT_LINE_BREAK.length) };
  const hardCutAt = HIGH_SURROGATE_PATTERN.test(head) ? TEXT_MAX_LENGTH - 1 : TEXT_MAX_LENGTH;
  return { part: text.slice(0, hardCutAt), rest: text.slice(hardCutAt) };
}

export function textPartTitleOf({ title, index, count }: { title: string; index: number; count: number }): string {
  return `${title} (${TEXT_PART_LABEL} ${index} ${TEXT_PART_OF_LABEL} ${count})`;
}
