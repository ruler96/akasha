import { fileURLToPath } from 'node:url';
import { nodeProcessSpawnerOf } from '@akasha/process-adapters';
import { describe, expect, it } from 'vitest';
import { TSX_BINARY } from './constants';

const processSpawner = nodeProcessSpawnerOf();
const CONSTANTS_FILE = fileURLToPath(new URL('./constants.ts', import.meta.url));
const PRINT_PORTS = `import(${JSON.stringify(CONSTANTS_FILE)}).then((m) => console.log(JSON.stringify([m.SERVER_PORT, m.INSPECTOR_PORT])))`;

async function portsOfRun(): Promise<number[]> {
  const { stdout } = await processSpawner.execute({ program: TSX_BINARY, args: ['--eval', PRINT_PORTS] });
  return JSON.parse(stdout) as number[];
}

describe('the e2e ports', () => {
  it('two runs at once get different server and inspector ports', async () => {
    const [firstRun, secondRun] = await Promise.all([portsOfRun(), portsOfRun()]);
    expect(new Set([...firstRun, ...secondRun]).size).toBe(4);
  });
});
