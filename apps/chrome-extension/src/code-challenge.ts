import { CODE_CHALLENGE_ALGORITHM, PADDING_PATTERN, STATE_BYTES, VERIFIER_BYTES } from './constants';

export type CodeChallenge = { verifier: string; challenge: string };

export function base64UrlOf({ bytes }: { bytes: Uint8Array }): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(PADDING_PATTERN, '');
}

export function randomTokenOf({ byteCount }: { byteCount: number }): string {
  return base64UrlOf({ bytes: crypto.getRandomValues(new Uint8Array(byteCount)) });
}

export function randomStateOf(): string {
  return randomTokenOf({ byteCount: STATE_BYTES });
}

export async function challengeOf({ verifier }: { verifier: string }): Promise<string> {
  const digest = await crypto.subtle.digest(CODE_CHALLENGE_ALGORITHM, new TextEncoder().encode(verifier));
  return base64UrlOf({ bytes: new Uint8Array(digest) });
}

export async function createCodeChallenge(): Promise<CodeChallenge> {
  const verifier = randomTokenOf({ byteCount: VERIFIER_BYTES });
  return { verifier, challenge: await challengeOf({ verifier }) };
}
