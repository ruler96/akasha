import { type HtmlTextPort } from '../html-text-port';

const HTML_SKIPPED_SELECTOR = 'script, style, noscript, template';
const HTML_BLOCK_SELECTOR =
  'p, div, li, ul, ol, h1, h2, h3, h4, h5, h6, tr, table, section, article, header, footer, nav, aside, main, blockquote, pre, form, fieldset, figure, figcaption, dl, dt, dd';
const HTML_BREAK_SELECTOR = 'br, hr';
const HTML_ELEMENT_SELECTOR = '*';
const HTML_NAMED_ENTITIES: ReadonlyMap<string, string> = new Map([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
  ['nbsp', ' '],
]);
const HTML_ENTITY_PATTERN = /&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi;
const HTML_MAX_CODE_POINT = 0x10ffff;
const HTML_SURROGATE_MIN = 0xd800;
const HTML_SURROGATE_MAX = 0xdfff;
const HTML_HEX_RADIX = 16;
const HTML_DECIMAL_RADIX = 10;
const HTML_INLINE_WHITESPACE_PATTERN = /[^\S\n]+/g;
const HTML_LINE_BREAKS_PATTERN = /\n+/g;

const LINE_BREAK = '\n';

function isCodePointValid({ codePoint }: { codePoint: number }): boolean {
  const isSurrogate = codePoint >= HTML_SURROGATE_MIN && codePoint <= HTML_SURROGATE_MAX;
  return codePoint <= HTML_MAX_CODE_POINT && !isSurrogate;
}

function characterOf({ entity, digits, radix }: { entity: string; digits: string; radix: number }): string {
  const codePoint = Number.parseInt(digits, radix);
  if (!isCodePointValid({ codePoint })) return entity;
  return String.fromCodePoint(codePoint);
}

function decodedEntitiesOf({ text }: { text: string }): string {
  return text.replace(HTML_ENTITY_PATTERN, (entity, decimal?: string, hexadecimal?: string, name?: string) => {
    if (decimal !== undefined) return characterOf({ entity, digits: decimal, radix: HTML_DECIMAL_RADIX });
    if (hexadecimal !== undefined) return characterOf({ entity, digits: hexadecimal, radix: HTML_HEX_RADIX });
    if (name === undefined) return entity;
    const named = HTML_NAMED_ENTITIES.get(name.toLowerCase());
    if (named === undefined) return entity;
    return named;
  });
}

function tidyOf({ text }: { text: string }): string {
  return text
    .split(LINE_BREAK)
    .map((line) => line.replace(HTML_INLINE_WHITESPACE_PATTERN, ' ').trim())
    .join(LINE_BREAK)
    .replace(HTML_LINE_BREAKS_PATTERN, LINE_BREAK)
    .trim();
}

export async function htmlTextOf({ bytes }: { bytes: ArrayBuffer }): Promise<string> {
  const pieces: string[] = [];
  const skipped = { depth: 0 };
  await new HTMLRewriter()
    .on(HTML_SKIPPED_SELECTOR, {
      element(element) {
        skipped.depth += 1;
        element.onEndTag(() => {
          skipped.depth -= 1;
        });
      },
    })
    .on(HTML_BLOCK_SELECTOR, {
      element(element) {
        pieces.push(LINE_BREAK);
        element.onEndTag(() => {
          pieces.push(LINE_BREAK);
        });
      },
    })
    .on(HTML_BREAK_SELECTOR, {
      element() {
        pieces.push(LINE_BREAK);
      },
    })
    .on(HTML_ELEMENT_SELECTOR, {
      text(chunk) {
        if (skipped.depth === 0) pieces.push(chunk.text);
      },
    })
    .transform(new Response(bytes))
    .arrayBuffer();
  return tidyOf({ text: decodedEntitiesOf({ text: pieces.join('') }) });
}

export function htmlTextPortOf(): HtmlTextPort {
  return htmlTextOf;
}
