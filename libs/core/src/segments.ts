const IGNORED_LINE_PATTERN = /^WEBVTT$|-->/;

export type Excerpt = { quote: string; spanStart: number; spanEnd: number };

export function queuedTextOf({ excerpts }: { excerpts: Excerpt[] }): string {
  return excerpts.map(({ quote }) => quote).join('\n');
}

export function segmentsOf({ text }: { text: string }): Excerpt[] {
  return text.split('\n').reduce<{ offset: number; excerpts: Excerpt[] }>(
    (accumulated, line) => {
      const lineStart = accumulated.offset;
      const quote = line.trim();
      const nextOffset = lineStart + line.length + 1;
      if (quote.length === 0 || IGNORED_LINE_PATTERN.test(quote)) {
        return { offset: nextOffset, excerpts: accumulated.excerpts };
      }
      const spanStart = lineStart + (line.length - line.trimStart().length);
      return {
        offset: nextOffset,
        excerpts: [...accumulated.excerpts, { quote, spanStart, spanEnd: spanStart + quote.length }],
      };
    },
    { offset: 0, excerpts: [] },
  ).excerpts;
}
