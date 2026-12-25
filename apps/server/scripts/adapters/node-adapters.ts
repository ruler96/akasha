import type { FileRunner } from '../../src/types/script-ports.types';
import { systemRandom } from '../../src/adapters/random-adapter';
import { systemPasskeyAuthenticator } from '@akasha/software-authenticator';
import type { Deadline, Environment, Pause, PasskeyAuthenticatorFactory, Random, Stopwatch } from '@akasha/core';
import type { Fetcher } from '@akasha/client';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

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

export function deadlineOf(): Deadline {
  return { signalAfter: ({ milliseconds }) => AbortSignal.timeout(milliseconds) };
}

export function fileRunnerOf(): FileRunner {
  return { run: ({ command, args, directory }) => execFileAsync(command, args, { cwd: directory }) };
}

export function systemRandomOf(): Random {
  return systemRandom();
}

export function passkeyAuthenticatorFactoryOf(): PasskeyAuthenticatorFactory {
  return { create: systemPasskeyAuthenticator };
}
