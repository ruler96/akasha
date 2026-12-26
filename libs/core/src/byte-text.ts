export enum ByteEncoding {
  Base64Url = 'base64url',
  Hex = 'hex',
}

const EMPTY_TEXT = '';
const BASE64_PLUS = '+';
const BASE64_SLASH = '/';
const BASE64URL_PLUS = '-';
const BASE64URL_SLASH = '_';
const BASE64_PADDING_PATTERN = /=+$/;
const HEX_RADIX = 16;
const HEX_DIGITS_PER_BYTE = 2;
const HEX_PAD_CHARACTER = '0';

function base64UrlOf({ bytes }: { bytes: Uint8Array }): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll(BASE64_PLUS, BASE64URL_PLUS)
    .replaceAll(BASE64_SLASH, BASE64URL_SLASH)
    .replace(BASE64_PADDING_PATTERN, EMPTY_TEXT);
}

function hexOf({ bytes }: { bytes: Uint8Array }): string {
  return Array.from(bytes, (byte) => byte.toString(HEX_RADIX).padStart(HEX_DIGITS_PER_BYTE, HEX_PAD_CHARACTER)).join(EMPTY_TEXT);
}

const TEXT_OF_BYTES: Record<ByteEncoding, ({ bytes }: { bytes: Uint8Array }) => string> = {
  [ByteEncoding.Base64Url]: base64UrlOf,
  [ByteEncoding.Hex]: hexOf,
};

export function textOfBytes({ bytes, encoding }: { bytes: Uint8Array; encoding: ByteEncoding }): string {
  return TEXT_OF_BYTES[encoding]({ bytes });
}

export function bytesOfHex({ text }: { text: string }): Uint8Array<ArrayBuffer> {
  return Uint8Array.from({ length: text.length / HEX_DIGITS_PER_BYTE }, (_, index) =>
    parseInt(text.slice(index * HEX_DIGITS_PER_BYTE, (index + 1) * HEX_DIGITS_PER_BYTE), HEX_RADIX),
  );
}
