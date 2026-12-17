import { spawnSync } from 'node:child_process';

const CLAUDE_PROGRAM = 'claude';
const CONFIGURATION_VARIABLE = 'CLAUDE_CONFIG_DIR';

export type ValidationResult = { status: number; output: string };

export function isClaudeAvailable(): boolean {
  return spawnSync(CLAUDE_PROGRAM, ['--version'], { stdio: 'ignore' }).status === 0;
}

export function validate({ target, configurationDirectory }: { target: string; configurationDirectory: string }): ValidationResult {
  const { status, stdout, stderr } = spawnSync(CLAUDE_PROGRAM, ['plugin', 'validate', target], {
    env: { ...process.env, [CONFIGURATION_VARIABLE]: configurationDirectory },
    encoding: 'utf8',
  });
  return { status: status === null ? 1 : status, output: `${stdout}${stderr}` };
}
