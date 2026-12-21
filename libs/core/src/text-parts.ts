import {
  CONTROL_CHARACTERS_PATTERN,
  HIGH_SURROGATE_PATTERN,
  LONE_SURROGATE_PATTERN,
  TEXT_LINE_BREAK,
  TEXT_MAX_LENGTH,
  TEXT_PART_LABEL,
  TEXT_PART_OF_LABEL,
  UTF8_CONTINUATION_MASK,
  UTF8_CONTINUATION_TAG,
  UTF8_FOUR_BYTE_LEAD,
  UTF8_MAX_BYTES_PER_CHARACTER,
  UTF8_THREE_BYTE_LEAD,
  UTF8_TWO_BYTE_LEAD,
  UNICODE_REPLACEMENT_CHARACTER,
} from './constants';

export type TextPart = { part: string; rest: string };

export type TextPartsTake = { parts: string[]; restLength: number };

export function sliceTextOf({ text, length }: { text: string; length: number }): string {
  const head = text.slice(0, length);
  return HIGH_SURROGATE_PATTERN.test(head) ? text.slice(0, length - 1) : head;
}

export function sanitizeTextOf({ text }: { text: string }): string {
  return text.replace(CONTROL_CHARACTERS_PATTERN, '').replace(LONE_SURROGATE_PATTERN, UNICODE_REPLACEMENT_CHARACTER);
}

export function cutTextPartOf({ text, isLast }: { text: string; isLast: boolean }): TextPart | null {
  if (text === '') return null;
  if (text.length <= TEXT_MAX_LENGTH) return isLast ? { part: text, rest: '' } : null;
  const head = sliceTextOf({ text, length: TEXT_MAX_LENGTH });
  const lineBreakAt = head.lastIndexOf(TEXT_LINE_BREAK);
  if (lineBreakAt > 0) return { part: text.slice(0, lineBreakAt), rest: text.slice(lineBreakAt + TEXT_LINE_BREAK.length) };
  return { part: head, rest: text.slice(head.length) };
}

export function textPartTitleOf({ title, index, count }: { title: string; index: number; count: number }): string {
  return `${title} (${TEXT_PART_LABEL} ${index} ${TEXT_PART_OF_LABEL} ${count})`;
}

export function takeTextPartsOf({ text, isLast, maxCount }: { text: string; isLast: boolean; maxCount: number }): TextPartsTake {
  const cut = maxCount === 0 ? null : cutTextPartOf({ text, isLast });
  if (cut === null) return { parts: [], restLength: text.length };
  const taken = takeTextPartsOf({ text: cut.rest, isLast, maxCount: maxCount - 1 });
  return { parts: [cut.part, ...taken.parts], restLength: taken.restLength };
}

function utf8LengthOf({ lead }: { lead: number }): number {
  if (lead < UTF8_TWO_BYTE_LEAD) return 1;
  if (lead < UTF8_THREE_BYTE_LEAD) return 2;
  if (lead < UTF8_FOUR_BYTE_LEAD) return 3;
  return UTF8_MAX_BYTES_PER_CHARACTER;
}

export function completeUtf8LengthOf({ bytes }: { bytes: Uint8Array }): number {
  const tail = Array.from(bytes.subarray(Math.max(0, bytes.length - UTF8_MAX_BYTES_PER_CHARACTER))).reverse();
  const lead = tail
    .map((byte, distance) => ({ byte, distance }))
    .find(({ byte }) => (byte & UTF8_CONTINUATION_MASK) !== UTF8_CONTINUATION_TAG);
  if (lead === undefined) return bytes.length;
  const leadAt = bytes.length - 1 - lead.distance;
  return leadAt + utf8LengthOf({ lead: lead.byte }) <= bytes.length ? bytes.length : leadAt;
}
