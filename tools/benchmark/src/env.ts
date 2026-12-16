import { readFileSync } from 'node:fs';
import { ENV_KEY_VALUE_SEPARATOR, ENV_QUOTE_PATTERN, FILE_NOT_FOUND_CODE, LINE_SEPARATOR, type EnvVariable } from './constants';
import { ENV_PATH } from './paths';

export function keyFromEnv({ envContent, variable }: { envContent: string; variable: EnvVariable }): string {
  const rawValue = envContent
    .split(LINE_SEPARATOR)
    .map((line) => line.trim())
    .filter((line) => line.startsWith(`${variable}${ENV_KEY_VALUE_SEPARATOR}`))
    .map((line) => line.slice(line.indexOf(ENV_KEY_VALUE_SEPARATOR) + 1).trim())
    .at(0);
  if (rawValue === undefined) throw new Error(`${variable} missing from the root .env`);
  const value = rawValue.replace(ENV_QUOTE_PATTERN, '$2');
  if (value.length === 0) throw new Error(`${variable} empty in the root .env`);
  return value;
}

export function loadKeyFromEnv({ variable }: { variable: EnvVariable }): string {
  try {
    return keyFromEnv({ envContent: readFileSync(ENV_PATH, 'utf8'), variable });
  } catch (error) {
    const isMissingFile = error instanceof Error && 'code' in error && error.code === FILE_NOT_FOUND_CODE;
    if (isMissingFile) throw new Error(`Root .env not found at ${ENV_PATH}`);
    throw error;
  }
}
