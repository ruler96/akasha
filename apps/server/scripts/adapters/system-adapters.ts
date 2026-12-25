import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, openSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import type { CommandRunner, DatabaseOpener, Hasher, ScriptFileSystem, ServerSpawner } from '../script-ports';

const execFileAsync = promisify(execFile);
const KILL_SIGNAL = 'SIGKILL';
const EXIT_EVENT = 'exit';
const APPEND_MODE = 'a';
const TEXT_ENCODING = 'utf8';
const SHA256_ALGORITHM = 'sha256';
const HEX_ENCODING = 'hex';

export function commandRunnerOf(): CommandRunner {
  return { run: ({ command, args, directory }) => execFileAsync(command, args, { cwd: directory }) };
}

export function serverSpawnerOf(): ServerSpawner {
  return {
    start: ({ command, args, directory, logPath }) => {
      const logDescriptor = openSync(logPath, APPEND_MODE);
      const server = spawn(command, args, { cwd: directory, stdio: ['ignore', logDescriptor, logDescriptor], detached: true });
      return {
        processIdentifier: server.pid,
        stop: async () => {
          if (server.pid === undefined || server.exitCode !== null || server.signalCode !== null) return;
          const exited = once(server, EXIT_EVENT);
          process.kill(-server.pid, KILL_SIGNAL);
          await exited;
        },
      };
    },
  };
}

export function scriptFileSystemOf(): ScriptFileSystem {
  return {
    readText: ({ path }) => readFileSync(path, TEXT_ENCODING),
    isDirectory: ({ path }) => statSync(path).isDirectory(),
    listNames: ({ directory }) => readdirSync(directory),
    makeTemporaryDirectory: ({ prefix }) => mkdtempSync(join(tmpdir(), prefix)),
    makeDirectoryInside: ({ parent, prefix }) => mkdtempSync(join(parent, prefix)),
  };
}

export function hasherOf(): Hasher {
  return { sha256Hex: ({ bytes }) => createHash(SHA256_ALGORITHM).update(bytes).digest(HEX_ENCODING) };
}

export function databaseOpenerOf(): DatabaseOpener {
  return { openReadOnly: ({ path }) => new DatabaseSync(path, { readOnly: true }) };
}
