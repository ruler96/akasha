import { TAG_LINE_END, UNTRUSTED_CLOSING_TAG, UNTRUSTED_OPENING_TAG } from './constants';

export function untrustedContentOf({ text }: { text: string }): string {
  const opening = text.indexOf(UNTRUSTED_OPENING_TAG);
  if (opening < 0) throw new Error('Server answered without its content block');
  const start = text.indexOf(TAG_LINE_END, opening) + TAG_LINE_END.length;
  return text.slice(start, text.lastIndexOf(UNTRUSTED_CLOSING_TAG));
}
