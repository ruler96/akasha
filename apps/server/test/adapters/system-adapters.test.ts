import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, openSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { commandRunnerOf, databaseOpenerOf, hasherOf, scriptFileSystemOf, serverSpawnerOf } from '../../scripts/adapters/system-adapters';

vi.mock('node:child_process', () => ({ execFile: vi.fn(), spawn: vi.fn() }));
vi.mock('node:events', () => ({ once: vi.fn() }));
vi.mock('node:os', () => ({ tmpdir: () => '/tmp-root' }));
vi.mock('node:sqlite', () => ({ DatabaseSync: vi.fn() }));
vi.mock('node:fs', () => ({
  mkdtempSync: vi.fn(),
  openSync: vi.fn(),
  readdirSync: vi.fn(),
  readFileSync: vi.fn(),
  statSync: vi.fn(),
}));

const ABC_SHA256 = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
const PROCESS_IDENTIFIER = 4321;
const LOG_DESCRIPTOR = 7;
const KILL_SIGNAL = 'SIGKILL';

type ExecutionCallback = (error: Error | null, result?: { stdout: string; stderr: string }) => void;

beforeEach(() => {
  vi.clearAllMocks();
});

describe('the command runner', () => {
  it('runs a command in the given directory and returns its output', async () => {
    vi.mocked(execFile).mockImplementation(((...parameters: unknown[]) => {
      const callback = parameters.at(-1) as ExecutionCallback;
      callback(null, { stdout: 'out', stderr: 'err' });
    }) as never);
    const result = await commandRunnerOf().run({ command: 'git', args: ['status'], directory: '/work' });
    expect(result).toEqual({ stdout: 'out', stderr: 'err' });
    expect(vi.mocked(execFile).mock.calls[0]?.slice(0, 3)).toEqual(['git', ['status'], { cwd: '/work' }]);
  });

  it('rejects when the command fails', async () => {
    const failure = new Error('exit 3');
    vi.mocked(execFile).mockImplementation(((...parameters: unknown[]) => {
      const callback = parameters.at(-1) as ExecutionCallback;
      callback(failure);
    }) as never);
    await expect(commandRunnerOf().run({ command: 'git', args: [], directory: '/work' })).rejects.toBe(failure);
  });
});

describe('the hasher', () => {
  it('hashes bytes with sha256 as hexadecimal', () => {
    expect(hasherOf().sha256Hex({ bytes: Buffer.from('abc') })).toBe(ABC_SHA256);
  });
});

describe('the script file system', () => {
  it('reads text, tells directories from files and lists names', () => {
    vi.mocked(readFileSync).mockReturnValue('hello');
    vi.mocked(statSync).mockReturnValue({ isDirectory: () => true } as never);
    vi.mocked(readdirSync).mockReturnValue(['a', 'b'] as never);
    const fileSystem = scriptFileSystemOf();
    expect(fileSystem.readText({ path: '/note.txt' })).toBe('hello');
    expect(readFileSync).toHaveBeenCalledWith('/note.txt', 'utf8');
    expect(fileSystem.isDirectory({ path: '/directory' })).toBe(true);
    expect(fileSystem.listNames({ directory: '/directory' })).toEqual(['a', 'b']);
  });

  it('makes a temporary directory under the system temporary directory and another inside a parent', () => {
    vi.mocked(mkdtempSync).mockReturnValue('/made');
    const fileSystem = scriptFileSystemOf();
    expect(fileSystem.makeTemporaryDirectory({ prefix: 'akasha-' })).toBe('/made');
    expect(mkdtempSync).toHaveBeenLastCalledWith('/tmp-root/akasha-');
    expect(fileSystem.makeDirectoryInside({ parent: '/state', prefix: 'persist-' })).toBe('/made');
    expect(mkdtempSync).toHaveBeenLastCalledWith('/state/persist-');
  });
});

describe('the database opener', () => {
  it('opens the database for reading only', () => {
    databaseOpenerOf().openReadOnly({ path: '/brain.sqlite' });
    expect(DatabaseSync).toHaveBeenCalledWith('/brain.sqlite', { readOnly: true });
  });
});

describe('the server spawner', () => {
  function startedServerOf({ exitCode, signalCode }: { exitCode: number | null; signalCode: string | null }) {
    vi.mocked(openSync).mockReturnValue(LOG_DESCRIPTOR);
    vi.mocked(spawn).mockReturnValue({ pid: PROCESS_IDENTIFIER, exitCode, signalCode } as never);
    vi.mocked(once).mockResolvedValue([] as never);
    return serverSpawnerOf().start({ command: 'wrangler', args: ['dev'], directory: '/server', logPath: '/state/main.log' });
  }

  it('spawns a detached process that appends to the log file and exposes its identifier', () => {
    const server = startedServerOf({ exitCode: null, signalCode: null });
    expect(openSync).toHaveBeenCalledWith('/state/main.log', 'a');
    expect(spawn).toHaveBeenCalledWith('wrangler', ['dev'], {
      cwd: '/server',
      stdio: ['ignore', LOG_DESCRIPTOR, LOG_DESCRIPTOR],
      detached: true,
    });
    expect(server.processIdentifier).toBe(PROCESS_IDENTIFIER);
  });

  it('kills the whole process group of a running server and waits for it to exit', async () => {
    const kill = vi.spyOn(process, 'kill').mockImplementation(() => true);
    await startedServerOf({ exitCode: null, signalCode: null }).stop();
    expect(kill).toHaveBeenCalledWith(-PROCESS_IDENTIFIER, KILL_SIGNAL);
    expect(once).toHaveBeenCalledTimes(1);
    kill.mockRestore();
  });

  it('does nothing when the server already exited', async () => {
    const kill = vi.spyOn(process, 'kill').mockImplementation(() => true);
    await startedServerOf({ exitCode: 0, signalCode: null }).stop();
    expect(kill).not.toHaveBeenCalled();
    kill.mockRestore();
  });
});
