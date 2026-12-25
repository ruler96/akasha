const BASE64_BLOCK_LENGTH = 4;
const BASE64_PLUS = '+';
const BASE64_SLASH = '/';
const BASE64_PADDING = '=';
const URL_MINUS = '-';
const URL_UNDERSCORE = '_';
const PADDING_PATTERN = /=+$/;

export function base64UrlOf({ bytes }: { bytes: Uint8Array }): string {
  const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');
  return btoa(binary).replaceAll(BASE64_PLUS, URL_MINUS).replaceAll(BASE64_SLASH, URL_UNDERSCORE).replace(PADDING_PATTERN, '');
}

export function bytesOfBase64Url({ text }: { text: string }): Uint8Array {
  const paddedLength = Math.ceil(text.length / BASE64_BLOCK_LENGTH) * BASE64_BLOCK_LENGTH;
  const standard = text.replaceAll(URL_MINUS, BASE64_PLUS).replaceAll(URL_UNDERSCORE, BASE64_SLASH).padEnd(paddedLength, BASE64_PADDING);
  return Uint8Array.from(atob(standard), (character) => character.charCodeAt(0));
}

export function utf8OfBase64Url({ text }: { text: string }): string {
  return new TextDecoder().decode(bytesOfBase64Url({ text }));
}
