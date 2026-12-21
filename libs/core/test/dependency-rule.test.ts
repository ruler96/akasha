import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SOURCE_DIRECTORY = fileURLToPath(new URL('../src', import.meta.url));
const TEST_FILE_PATTERN = /\.test\.ts$/;

const FORBIDDEN_TOKENS: Record<string, RegExp> = {
  fetch: /\bfetch\b/,
  setTimeout: /\bsetTimeout\b/,
  setInterval: /\bsetInterval\b/,
  'Date.now': /\bDate\.now\(/,
  'Math.random': /\bMath\.random\(/,
  crypto: /\bcrypto\b|\brandomUUID\b/,
  'process.env': /\bprocess\.env\b/,
  'performance.now': /\bperformance\.now\(/,
  'node module': /['"]node:/,
};

const PENDING_ALLOW_LIST: Record<string, string[]> = {
  fetch: ['typesafe.ts', 'verifier.ts'],
  setTimeout: ['hybrid-sources.ts'],
  'performance.now': ['typesafe.ts', 'hybrid-sources.ts'],
  'Date.now': ['source-vectors.ts'],
};

type Violation = { file: string; token: string };

function sourceFilesOf({ directory }: { directory: string }): string[] {
  return readdirSync(directory, { recursive: true, encoding: 'utf8' }).filter(
    (name) => name.endsWith('.ts') && !TEST_FILE_PATTERN.test(name),
  );
}

function violationsOf({ file }: { file: string }): Violation[] {
  const text = readFileSync(`${SOURCE_DIRECTORY}/${file}`, 'utf8');
  return Object.entries(FORBIDDEN_TOKENS)
    .filter(([, pattern]) => pattern.test(text))
    .map(([token]) => ({ file, token }));
}

function allowedKeysOf(): string[] {
  return Object.entries(PENDING_ALLOW_LIST).flatMap(([token, files]) => files.map((file) => `${file}:${token}`));
}

describe('dependency rule for libs/core', () => {
  const violations = sourceFilesOf({ directory: SOURCE_DIRECTORY }).flatMap((file) => violationsOf({ file }));
  const violationKeys = violations.map(({ file, token }) => `${file}:${token}`);

  it('has no I/O, timer, clock, randomness or env use outside the allow-list', () => {
    expect(violationKeys.filter((key) => !allowedKeysOf().includes(key))).toEqual([]);
  });

  it('removes an allow-list entry as soon as its violation is gone', () => {
    expect(allowedKeysOf().filter((key) => !violationKeys.includes(key))).toEqual([]);
  });
});
