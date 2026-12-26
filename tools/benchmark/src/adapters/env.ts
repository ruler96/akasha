import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Environment } from '@akasha/core';
import { ENV_KEY_VALUE_SEPARATOR, ENV_QUOTED_VALUE_REGEX, FILE_NOT_FOUND_CODE, LINE_SEPARATOR } from '../constants';

const ENV_PATH = fileURLToPath(new URL('../../../../.env', import.meta.url));

function valueFromEnvContent({ envContent, name }: { envContent: string; name: string }): string | null {
  const rawValue = envContent
    .split(LINE_SEPARATOR)
    .map((line) => line.trim())
    .filter((line) => line.startsWith(`${name}${ENV_KEY_VALUE_SEPARATOR}`))
    .map((line) => line.slice(line.indexOf(ENV_KEY_VALUE_SEPARATOR) + 1).trim())
    .at(0);
  if (rawValue === undefined) return null;
  return rawValue.replace(ENV_QUOTED_VALUE_REGEX, '$2');
}

function rootEnvContentOf(): string {
  try {
    return readFileSync(ENV_PATH, 'utf8');
  } catch (error) {
    const isMissingFile = error instanceof Error && 'code' in error && error.code === FILE_NOT_FOUND_CODE;
    if (isMissingFile) throw new Error(`Root .env not found at ${ENV_PATH}`);
    throw error;
  }
}

export function environmentOf(): Environment {
  return { valueOf: ({ name }) => valueFromEnvContent({ envContent: rootEnvContentOf(), name }) };
}
