import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { type ServerConfigurationReader, type ServerDatabase } from '../types/script-ports.types';

const CONFIGURATION_PATH = 'wrangler.toml';
const DIRECTORY_BINDING = 'DIRECTORY';
const PRODUCTION_ENVIRONMENT = 'production';
const PERSIST_TO_FLAG = '--persist-to';
const PACKAGE_RUNNER = 'pnpm';

function wranglerExecuteArguments({
  statement,
  isRemote,
  persistTo = null,
}: {
  statement: string;
  isRemote: boolean;
  persistTo?: string | null;
}): string[] {
  const target = isRemote ? ['--remote', '--env', PRODUCTION_ENVIRONMENT] : ['--local'];
  const persistence = persistTo === null ? [] : [PERSIST_TO_FLAG, persistTo];
  return ['exec', 'wrangler', 'd1', 'execute', DIRECTORY_BINDING, ...target, ...persistence, '--command', statement];
}

export function serverDatabaseOf(): ServerDatabase {
  return {
    execute: ({ statement, isRemote, persistTo }) => {
      execFileSync(PACKAGE_RUNNER, wranglerExecuteArguments({ statement, isRemote, persistTo }), {
        stdio: ['ignore', 'ignore', 'inherit'],
      });
    },
  };
}

export function serverConfigurationOf(): ServerConfigurationReader {
  return { readText: () => readFileSync(CONFIGURATION_PATH, 'utf8') };
}
