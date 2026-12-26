import type { ValidationResult } from './types/plugin.types';
import { nodeProcessSpawnerOf } from '@akasha/process-adapters';

const CLAUDE_PROGRAM = 'claude';
const CONFIGURATION_VARIABLE = 'CLAUDE_CONFIG_DIR';
const processSpawner = nodeProcessSpawnerOf();

export function isClaudeAvailable(): boolean {
  return processSpawner.runSync({ program: CLAUDE_PROGRAM, args: ['--version'] }).status === 0;
}

export function validate({ target, configurationDirectory }: { target: string; configurationDirectory: string }): ValidationResult {
  const { status, stdout, stderr } = processSpawner.runSync({
    program: CLAUDE_PROGRAM,
    args: ['plugin', 'validate', target],
    env: { ...process.env, [CONFIGURATION_VARIABLE]: configurationDirectory },
  });
  return { status: status === null ? 1 : status, output: `${stdout}${stderr}` };
}
