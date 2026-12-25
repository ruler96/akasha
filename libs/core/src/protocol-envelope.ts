import {
  EVENT_DATA_PREFIX,
  EVENT_STREAM_TYPE,
  LINE_SEPARATOR,
  TAG_LINE_END,
  UNTRUSTED_CLOSING_TAG,
  UNTRUSTED_OPENING_TAG,
} from './constants';
import { parseJson } from './json-text';

export function protocolBodyOf({ text, contentType }: { text: string; contentType: string | null }): unknown {
  const isEventStream = contentType !== null && contentType.includes(EVENT_STREAM_TYPE);
  if (!isEventStream) return parseJson({ text });
  const dataLine = text.split(LINE_SEPARATOR).find((line) => line.startsWith(EVENT_DATA_PREFIX));
  if (dataLine === undefined) throw new Error('Server answered with an event stream without data');
  return parseJson({ text: dataLine.slice(EVENT_DATA_PREFIX.length) });
}

export function untrustedContentOf({ text }: { text: string }): string {
  const opening = text.indexOf(UNTRUSTED_OPENING_TAG);
  if (opening < 0) throw new Error('Server answered without its content block');
  const start = text.indexOf(TAG_LINE_END, opening) + TAG_LINE_END.length;
  return text.slice(start, text.lastIndexOf(UNTRUSTED_CLOSING_TAG));
}

export type ProtocolAnswerReader = ({ response }: { response: Response }) => Promise<unknown>;
