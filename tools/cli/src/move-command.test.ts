import { DEFAULT_LOCALE, MOVE_SOURCES_MAX_COUNT, PORTUGUESE_LOCALE } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { Command } from './constants';
import { createFakeMoveServer } from '../test/fakes/fake-move-server';
import { moveReportLines, parseMoveCommandLine, runMove } from './move-command';
import { SILENT_PROGRESS } from './progress';

const SESSION = { serverUrl: 'https://akasha.example/mcp', token: 'token' };

describe('move command line', () => {
  it('takes a target box and repeated source ids and references', () => {
    expect(
      parseMoveCommandLine({
        argv: [Command.Move, '--to', 'work-vault', '--source-id', 'a', '--source-id', 'b', '--reference', 'notion:1'],
      }),
    ).toEqual({ toBox: 'work-vault', sourceIds: ['a', 'b'], externalReferences: ['notion:1'] });
  });

  it('refuses a missing box, an empty selection and another command', () => {
    expect(() => parseMoveCommandLine({ argv: [Command.Move, '--source-id', 'a'] })).toThrow('usage: akasha move');
    expect(() => parseMoveCommandLine({ argv: [Command.Move, '--to', 'work-vault'] })).toThrow('usage: akasha move');
    expect(() => parseMoveCommandLine({ argv: [Command.Verify, '--to', 'work-vault', '--source-id', 'a'] })).toThrow('usage: akasha move');
  });
});

describe('runMove', () => {
  it('sends the selection and sums the outcomes, listing failures', async () => {
    const server = createFakeMoveServer();
    const report = await runMove({
      session: SESSION,
      fetcher: server.fetcher,
      toBox: 'work-vault',
      sourceIds: ['a'],
      externalReferences: ['notion:1', 'already-there', 'missing'],
      progress: SILENT_PROGRESS,
    });
    expect(server.requests).toEqual([
      { toBox: 'work-vault', sourceIds: ['a'], externalReferences: ['notion:1', 'already-there', 'missing'] },
    ]);
    expect(report).toEqual({ moved: 2, unchanged: 1, failures: [{ requested: 'missing', reason: 'Source not found' }] });
    expect(moveReportLines({ report, locale: DEFAULT_LOCALE })).toEqual([
      'moved 2, 1 already in the box, 1 failed',
      'missing: Source not found',
    ]);
  });

  it('splits a large selection into server-sized calls', async () => {
    const server = createFakeMoveServer();
    const sourceIds = Array.from({ length: MOVE_SOURCES_MAX_COUNT + 5 }, (_, index) => `source-${index}`);
    const report = await runMove({
      session: SESSION,
      fetcher: server.fetcher,
      toBox: 'work-vault',
      sourceIds,
      externalReferences: [],
      progress: SILENT_PROGRESS,
    });
    expect(server.requests.map((request) => request.sourceIds.length)).toEqual([MOVE_SOURCES_MAX_COUNT, 5]);
    expect(server.requests.every((request) => request.externalReferences.length === 0)).toBe(true);
    expect(report.moved).toBe(MOVE_SOURCES_MAX_COUNT + 5);
  });
});

describe('moveReportLines', () => {
  it('says no reason was reported, in the locale of the person, when the server gave none', () => {
    const report = { moved: 0, unchanged: 0, failures: [{ requested: 'missing', reason: null }] };
    expect(moveReportLines({ report, locale: DEFAULT_LOCALE })).toEqual([
      'moved 0, 0 already in the box, 1 failed',
      'missing: no reason reported',
    ]);
    expect(moveReportLines({ report, locale: PORTUGUESE_LOCALE })).toEqual([
      'movidos 0, 0 já estavam na caixa, 1 falharam',
      'missing: nenhum motivo relatado',
    ]);
  });
});
