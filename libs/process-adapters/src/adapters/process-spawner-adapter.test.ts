import { describe, expect, it } from 'vitest';
import { nodeProcessSpawnerOf } from './process-spawner-adapter';

const ECHO_SCRIPT = 'process.stdout.write("ok")';
const FAILING_SCRIPT = 'process.exit(3)';

describe('node process spawner', () => {
  it('runs a program synchronously and returns its output and status', () => {
    const result = nodeProcessSpawnerOf().runSync({ program: process.execPath, args: ['-e', ECHO_SCRIPT] });
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('ok');
  });

  it('reports a failing exit status without throwing', () => {
    const result = nodeProcessSpawnerOf().runSync({ program: process.execPath, args: ['-e', FAILING_SCRIPT] });
    expect(result.status).toBe(3);
  });

  it('executes a program synchronously and returns its output', () => {
    expect(nodeProcessSpawnerOf().executeSync({ program: process.execPath, args: ['-e', ECHO_SCRIPT] })).toEqual({
      stdout: 'ok',
      stderr: '',
    });
  });

  it('throws when an executed program exits with a failing status', () => {
    expect(() => nodeProcessSpawnerOf().executeSync({ program: process.execPath, args: ['-e', FAILING_SCRIPT] })).toThrow();
  });

  it('executes a program and resolves with its output', async () => {
    const output = await nodeProcessSpawnerOf().execute({ program: process.execPath, args: ['-e', ECHO_SCRIPT] });
    expect(output).toEqual({ stdout: 'ok', stderr: '' });
  });

  it('rejects when an executed program exits with a failing status', async () => {
    await expect(nodeProcessSpawnerOf().execute({ program: process.execPath, args: ['-e', FAILING_SCRIPT] })).rejects.toThrow();
  });

  it('starts a program and reports its output when it closes', async () => {
    const child = nodeProcessSpawnerOf().start({ program: process.execPath, args: ['-e', ECHO_SCRIPT] });
    let output = '';
    child.stdout?.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8');
    });
    const status = await new Promise<number | null>((resolve) => child.on('close', (code) => resolve(code)));
    expect(status).toBe(0);
    expect(output).toBe('ok');
  });
});
