import type { FileRunner, PackageRunner, TextFileReader } from '../script-ports';
import type { Deadline, Environment, FreePortFinder, Pause, Stopwatch } from '@akasha/core';
import type { Fetcher } from '@akasha/client';
import { createServer } from 'node:net';
import { execFile, execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const PACKAGE_RUNNER = 'pnpm';

export function httpFetchOf(): Fetcher {
  return (input, init) => fetch(input, init);
}

export function pauseOf(): Pause {
  return ({ milliseconds, signal }) =>
    new Promise((resolvePause, rejectPause) => {
      if (signal.aborted) return rejectPause(signal.reason);
      const timer = setTimeout(resolvePause, milliseconds);
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          rejectPause(signal.reason);
        },
        { once: true },
      );
    });
}

export function stopwatchOf(): Stopwatch {
  return { monotonicMilliseconds: () => performance.now() };
}

export function environmentOf(): Environment {
  return {
    valueOf: ({ name }) => {
      const value = process.env[name];
      return value === undefined ? null : value;
    },
  };
}

export function freePortFinderOf(): FreePortFinder {
  return {
    freePort: () =>
      new Promise((resolvePort, rejectPort) => {
        const probe = createServer();
        probe.once('error', rejectPort);
        probe.listen(0, '127.0.0.1', () => {
          const address = probe.address();
          probe.close(() => {
            if (address === null || typeof address === 'string') return rejectPort(new Error('No free local port'));
            resolvePort(address.port);
          });
        });
      }),
  };
}

export function deadlineOf(): Deadline {
  return { signalAfter: ({ milliseconds }) => AbortSignal.timeout(milliseconds) };
}

export function textFileReaderOf(): TextFileReader {
  return { readText: ({ path }) => readFileSync(path, 'utf8') };
}

export function packageRunnerOf(): PackageRunner {
  return { runSync: ({ args }) => execFileSync(PACKAGE_RUNNER, args, { stdio: ['ignore', 'ignore', 'inherit'] }) };
}

export function fileRunnerOf(): FileRunner {
  return { run: ({ command, args, directory }) => execFileAsync(command, args, { cwd: directory }) };
}
