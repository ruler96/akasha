enum TransferEncoding {
  Base64 = 'base64',
  QuotedPrintable = 'quoted-printable',
}

export type EmailPart = { mime: string; charset: string; filename: string | null; isAttachment: boolean; bytes: ArrayBuffer };

export type ParsedEmail = { headers: Record<string, string>; parts: EmailPart[] };

type Entity = { headers: Record<string, string>; body: string };

type Parameters = Record<string, string | undefined>;

const TEXT_MIME_PREFIX = 'text/';
const MULTIPART_MIME_PREFIX = 'multipart/';
const MESSAGE_MIME = 'message/rfc822';
const DEFAULT_MIME = 'text/plain';
const DEFAULT_CHARSET = 'utf-8';
const LATIN1_CHUNK_BYTES = 8192;
const HEX_RADIX = 16;
const EMPTY_TEXT = '';
const CONTENT_TYPE_HEADER = 'content-type';
const CONTENT_TRANSFER_ENCODING_HEADER = 'content-transfer-encoding';
const CONTENT_DISPOSITION_HEADER = 'content-disposition';
const ATTACHMENT_DISPOSITION = 'attachment';
const BOUNDARY_PARAMETER = 'boundary';
const CHARSET_PARAMETER = 'charset';
const FILENAME_PARAMETER = 'filename';
const NAME_PARAMETER = 'name';
const BASE64_ENCODED_WORD = 'b';
const ENCODED_WORD_SPACE = '_';
const LINE_BREAK = '\n';
const HEADER_BODY_SEPARATOR_PATTERN = /\r?\n\r?\n/;
const LINE_BREAK_PATTERN = /\r?\n/;
const CONTINUATION_PATTERN = /\r?\n[ \t]+/g;
const PARAMETER_PATTERN = /;\s*([^=\s;]+)\s*=\s*"?([^";]*?)"?\s*(?=;|$)/g;
const MIME_TYPE_SUFFIX_PATTERN = /;.*$/s;
const SOFT_LINE_BREAK_PATTERN = /=\r?\n/g;
const QUOTED_PRINTABLE_BYTE_PATTERN = /=([0-9A-Fa-f]{2})/g;
const BASE64_WHITESPACE_PATTERN = /\s/g;
const ENCODED_WORD_PATTERN = /=\?([^?\s]+)\?([BbQq])\?([^?\s]*)\?=/g;
const LEADING_LINE_BREAK_PATTERN = /^\r?\n/;
const TRAILING_LINE_BREAK_PATTERN = /\r?\n$/;
const CLOSING_DELIMITER_SUFFIX = '--';

function arrayBufferOf({ bytes }: { bytes: Uint8Array }): ArrayBuffer {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return copy;
}

function bytesOfLatin1({ text }: { text: string }): Uint8Array {
  return Uint8Array.from(text, (character) => character.charCodeAt(0));
}

function latin1Of({ bytes }: { bytes: ArrayBuffer }): string {
  const view = new Uint8Array(bytes);
  const chunkCount = Math.ceil(view.length / LATIN1_CHUNK_BYTES);
  return Array.from({ length: chunkCount }, (_, index) =>
    String.fromCharCode(...view.subarray(index * LATIN1_CHUNK_BYTES, (index + 1) * LATIN1_CHUNK_BYTES)),
  ).join(EMPTY_TEXT);
}

function decoderOf({ charset }: { charset: string }): TextDecoder {
  try {
    return new TextDecoder(charset);
  } catch {
    throw new Error(`unknown charset ${charset}`);
  }
}

export function decodeTextOf({ bytes, charset }: { bytes: Uint8Array; charset: string }): string {
  return decoderOf({ charset }).decode(bytes);
}

function quotedPrintableTextOf({ text }: { text: string }): string {
  return text
    .replace(SOFT_LINE_BREAK_PATTERN, EMPTY_TEXT)
    .replace(QUOTED_PRINTABLE_BYTE_PATTERN, (_, hexadecimal: string) => String.fromCharCode(Number.parseInt(hexadecimal, HEX_RADIX)));
}

function decodedWordOf({ charset, encoding, payload }: { charset: string; encoding: string; payload: string }): string {
  const bytes =
    encoding.toLowerCase() === BASE64_ENCODED_WORD
      ? bytesOfLatin1({ text: atob(payload) })
      : bytesOfLatin1({ text: quotedPrintableTextOf({ text: payload.replaceAll(ENCODED_WORD_SPACE, ' ') }) });
  return decodeTextOf({ bytes, charset });
}

function decodedEncodedWordsOf({ text }: { text: string }): string {
  return text.replace(ENCODED_WORD_PATTERN, (_, charset: string, encoding: string, payload: string) =>
    decodedWordOf({ charset, encoding, payload }),
  );
}

function parametersOf({ value }: { value: string }): Parameters {
  return Object.fromEntries(
    Array.from(value.matchAll(PARAMETER_PATTERN), ([, name, parameterValue]) => [String(name).toLowerCase(), parameterValue]),
  );
}

function headersOf({ block }: { block: string }): Record<string, string> {
  return block
    .replace(CONTINUATION_PATTERN, ' ')
    .split(LINE_BREAK_PATTERN)
    .reduce<Record<string, string>>((headers, line) => {
      const colonAt = line.indexOf(':');
      const name = line.slice(0, colonAt).trim().toLowerCase();
      if (colonAt <= 0) return headers;
      if (name in headers) return headers;
      const value = decodeTextOf({ bytes: bytesOfLatin1({ text: line.slice(colonAt + 1) }), charset: DEFAULT_CHARSET });
      return { ...headers, [name]: decodedEncodedWordsOf({ text: value.trim() }) };
    }, {});
}

function entityOf({ raw }: { raw: string }): Entity {
  const separator = HEADER_BODY_SEPARATOR_PATTERN.exec(raw);
  if (separator === null) return { headers: headersOf({ block: raw }), body: EMPTY_TEXT };
  return {
    headers: headersOf({ block: raw.slice(0, separator.index) }),
    body: raw.slice(separator.index + separator[0].length),
  };
}

function valueOrOf({ value, fallback }: { value: string | undefined; fallback: string }): string {
  if (value === undefined) return fallback;
  return value;
}

function headerValueOf({ headers, name }: { headers: Record<string, string>; name: string }): string {
  return valueOrOf({ value: headers[name], fallback: EMPTY_TEXT });
}

function bodyBytesOf({ body, encoding }: { body: string; encoding: string }): Uint8Array {
  if (encoding === TransferEncoding.Base64) return bytesOfLatin1({ text: atob(body.replace(BASE64_WHITESPACE_PATTERN, EMPTY_TEXT)) });
  if (encoding === TransferEncoding.QuotedPrintable) return bytesOfLatin1({ text: quotedPrintableTextOf({ text: body }) });
  return bytesOfLatin1({ text: body });
}

function isBodySectionOf({ section }: { section: string }): boolean {
  return section.startsWith(CLOSING_DELIMITER_SUFFIX) === false;
}

function isAttachmentOf({ disposition, mime }: { disposition: string; mime: string }): boolean {
  if (disposition.startsWith(ATTACHMENT_DISPOSITION)) return true;
  return mime.startsWith(TEXT_MIME_PREFIX) === false;
}

function sectionsOf({ body, boundary }: { body: string; boundary: string }): string[] {
  const [, ...sections] = body.split(`--${boundary}`);
  return sections
    .filter((section) => isBodySectionOf({ section }))
    .map((section) => section.replace(LEADING_LINE_BREAK_PATTERN, EMPTY_TEXT).replace(TRAILING_LINE_BREAK_PATTERN, EMPTY_TEXT));
}

function filenameOf({ disposition, parameters }: { disposition: Parameters; parameters: Parameters }): string | null {
  const declared = [disposition[FILENAME_PARAMETER], parameters[NAME_PARAMETER]].find((value) => value !== undefined);
  if (declared === undefined) return null;
  return decodedEncodedWordsOf({ text: declared });
}

function partsOf({ raw }: { raw: string }): EmailPart[] {
  const { headers, body } = entityOf({ raw });
  const contentType = headerValueOf({ headers, name: CONTENT_TYPE_HEADER });
  const declaredMime = contentType.replace(MIME_TYPE_SUFFIX_PATTERN, EMPTY_TEXT).trim().toLowerCase();
  const mime = declaredMime === EMPTY_TEXT ? DEFAULT_MIME : declaredMime;
  const parameters = parametersOf({ value: contentType });
  const boundary = parameters[BOUNDARY_PARAMETER];
  if (mime.startsWith(MULTIPART_MIME_PREFIX) && boundary !== undefined) {
    return sectionsOf({ body, boundary }).flatMap((section) => partsOf({ raw: section }));
  }
  if (mime === MESSAGE_MIME) {
    return [
      {
        mime,
        charset: DEFAULT_CHARSET,
        filename: null,
        isAttachment: true,
        bytes: arrayBufferOf({ bytes: bytesOfLatin1({ text: body }) }),
      },
    ];
  }
  const encoding = headerValueOf({ headers, name: CONTENT_TRANSFER_ENCODING_HEADER }).trim().toLowerCase();
  const disposition = headerValueOf({ headers, name: CONTENT_DISPOSITION_HEADER }).toLowerCase();
  return [
    {
      mime,
      charset: valueOrOf({ value: parameters[CHARSET_PARAMETER], fallback: DEFAULT_CHARSET }),
      filename: filenameOf({ disposition: parametersOf({ value: disposition }), parameters }),
      isAttachment: isAttachmentOf({ disposition, mime }),
      bytes: arrayBufferOf({ bytes: bodyBytesOf({ body, encoding }) }),
    },
  ];
}

export function parseEmailOf({ bytes }: { bytes: ArrayBuffer }): ParsedEmail {
  const raw = latin1Of({ bytes });
  return { headers: entityOf({ raw }).headers, parts: partsOf({ raw }) };
}
