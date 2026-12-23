import { DEFAULT_LOCALE } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { spawnEndOf, spawnEndTextOf } from './spawn-outcome';

describe('the end of a spawned command', () => {
  it('names the signal that killed it', () => {
    expect(spawnEndTextOf({ end: spawnEndOf({ result: { status: null, signal: 'SIGKILL' } }), locale: DEFAULT_LOCALE })).toBe(
      'killed by SIGKILL',
    );
  });

  it('names the spawn error code before the signal, when the output overflowed its buffer', () => {
    const error = Object.assign(new Error('spawnSync /bin/sh ENOBUFS'), { code: 'ENOBUFS' });
    expect(spawnEndTextOf({ end: spawnEndOf({ result: { status: null, signal: 'SIGTERM', error } }), locale: DEFAULT_LOCALE })).toBe(
      'spawn error ENOBUFS',
    );
  });

  it('names the error message when the spawn error has no code', () => {
    const error = new Error('spawn boom');
    expect(spawnEndTextOf({ end: spawnEndOf({ result: { status: null, signal: null, error } }), locale: DEFAULT_LOCALE })).toBe(
      'spawn error spawn boom',
    );
  });

  it('names the exit status of a command that ended on its own', () => {
    expect(spawnEndTextOf({ end: spawnEndOf({ result: { status: 1, signal: null } }), locale: DEFAULT_LOCALE })).toBe('exit 1');
  });

  it('writes the end of a command in Portuguese', () => {
    const killed = spawnEndOf({ result: { status: null, signal: 'SIGKILL' } });
    const exited = spawnEndOf({ result: { status: 1, signal: null } });
    expect(spawnEndTextOf({ end: killed, locale: 'pt-BR' })).toBe('encerrado por SIGKILL');
    expect(spawnEndTextOf({ end: exited, locale: 'pt-BR' })).toBe('saída 1');
  });
});
