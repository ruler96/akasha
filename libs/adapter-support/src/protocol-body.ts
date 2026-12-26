import { EVENT_DATA_PREFIX, EVENT_STREAM_TYPE, LINE_SEPARATOR } from '@akasha/core';
import { parseJson } from './json';

export function protocolBodyOf({ text, contentType }: { text: string; contentType: string | null }): unknown {
  const isEventStream = contentType !== null && contentType.includes(EVENT_STREAM_TYPE);
  if (!isEventStream) return parseJson({ text });
  const dataLine = text.split(LINE_SEPARATOR).find((line) => line.startsWith(EVENT_DATA_PREFIX));
  if (dataLine === undefined) throw new Error('Server answered with an event stream without data');
  return parseJson({ text: dataLine.slice(EVENT_DATA_PREFIX.length) });
}
