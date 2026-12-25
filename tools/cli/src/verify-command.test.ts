import { nodeRetryAdapters } from './adapters/node-adapters';
import { MILLISECONDS_PER_SECOND, withRateLimitRetry } from '@akasha/client';
import { describe, expect, it } from 'vitest';
import { Command, VERIFY_RATE_LIMIT_MAX_WAITS } from './constants';
import { createFakeVerifyServer, RATE_LIMIT_RETRY_SECONDS } from '../test/fakes/fake-verify-server';
import { parseVerifyCommandLine, runVerify, verifyReportLines } from './verify-command';
import { ProgressUnit, SILENT_PROGRESS, type ProgressState } from './progress';
import { DEFAULT_LOCALE } from '@akasha/core';

const SESSION = { serverUrl: 'https://akasha.example/mcp', token: 'token' };

describe('verify command line', () => {
  it('takes a box and an optional dry run', () => {
    expect(parseVerifyCommandLine({ argv: [Command.Verify, '--box', 'work-vault', '--dry-run'] })).toEqual({
      boxSlug: 'work-vault',
      dryRun: true,
      includeUnrecorded: false,
    });
    expect(parseVerifyCommandLine({ argv: [Command.Verify, '--box', 'work-vault'] })).toEqual({
      boxSlug: 'work-vault',
      dryRun: false,
      includeUnrecorded: false,
    });
  });

  it('includes unrecorded sources only when asked', () => {
    expect(parseVerifyCommandLine({ argv: [Command.Verify, '--box', 'work-vault', '--include-unrecorded'] })).toMatchObject({
      includeUnrecorded: true,
    });
  });

  it('refuses a missing box and another command', () => {
    expect(() => parseVerifyCommandLine({ argv: [Command.Verify] })).toThrow('usage: akasha verify');
    expect(() => parseVerifyCommandLine({ argv: [Command.Import, '--box', 'x'] })).toThrow('usage: akasha verify');
  });
});

describe('runVerify', () => {
  it('loops by cursor until the server has nothing left and sums the pages', async () => {
    const server = createFakeVerifyServer({
      pages: [
        { sources: 20, nextCursor: 'cursor-1' },
        { sources: 20, nextCursor: 'cursor-2' },
        { sources: 5, nextCursor: null },
      ],
    });
    const report = await runVerify({
      pause: async () => undefined,
      session: SESSION,
      fetcher: server.fetcher,
      boxSlug: 'work-vault',
      dryRun: false,
      includeUnrecorded: false,
      progress: SILENT_PROGRESS,
    });
    expect(report).toMatchObject({ pages: 3, sources: 45, verified: 45, unavailable: 0 });
    expect(server.requests.map((request) => request.cursor)).toEqual([null, 'cursor-1', 'cursor-2']);
    expect(server.requests.every((request) => request.boxSlug === 'work-vault' && request.dryRun === false)).toBe(true);
    expect(server.requests.every((request) => request.includeUnrecorded === false)).toBe(true);
  });

  it('reports the pages it has verified as it goes', async () => {
    const server = createFakeVerifyServer({
      pages: [
        { sources: 20, nextCursor: 'cursor-1' },
        { sources: 5, nextCursor: null },
      ],
    });
    const updates: ProgressState[] = [];
    await runVerify({
      pause: async () => undefined,
      session: SESSION,
      fetcher: server.fetcher,
      boxSlug: 'work-vault',
      dryRun: false,
      includeUnrecorded: false,
      progress: { update: (state) => updates.push(state) },
    });
    expect(updates.map((state) => state.done)).toEqual([1, 2]);
    expect(updates.every((state) => state.unit === ProgressUnit.Pages && state.total === null)).toBe(true);
  });

  it('sends includeUnrecorded when asked', async () => {
    const server = createFakeVerifyServer({ pages: [{ sources: 1, nextCursor: null }] });
    await runVerify({
      pause: async () => undefined,
      session: SESSION,
      fetcher: server.fetcher,
      boxSlug: 'work-vault',
      dryRun: false,
      includeUnrecorded: true,
      progress: SILENT_PROGRESS,
    });
    expect(server.requests.map((request) => request.includeUnrecorded)).toEqual([true]);
  });

  it('a dry run sends dryRun and sums the estimated cost', async () => {
    const server = createFakeVerifyServer({
      pages: [
        { sources: 20, nextCursor: 'cursor-1' },
        { sources: 3, nextCursor: null },
      ],
    });
    const report = await runVerify({
      pause: async () => undefined,
      session: SESSION,
      fetcher: server.fetcher,
      boxSlug: 'work-vault',
      dryRun: true,
      includeUnrecorded: false,
      progress: SILENT_PROGRESS,
    });
    expect(server.requests.every((request) => request.dryRun)).toBe(true);
    expect(report).toMatchObject({ sources: 23, verified: 0 });
    expect(report.estimatedUsd).toBeCloseTo(23 * 0.001, 10);
    expect(verifyReportLines({ report, dryRun: true, locale: DEFAULT_LOCALE })[0]).toContain('23 sources');
  });

  it('waits out HTTP 429 and finishes', async () => {
    const server = createFakeVerifyServer({ pages: [{ sources: 2, nextCursor: null }], rateLimitedCalls: 2 });
    const pauses: number[] = [];
    const fetcher = withRateLimitRetry({
      ...nodeRetryAdapters(),
      fetcher: server.fetcher,
      pause: async ({ milliseconds }) => {
        pauses.push(milliseconds);
      },
    });
    const report = await runVerify({
      pause: async () => undefined,
      session: SESSION,
      fetcher,
      boxSlug: 'work-vault',
      dryRun: false,
      includeUnrecorded: false,
      progress: SILENT_PROGRESS,
    });
    expect(report).toMatchObject({ pages: 1, verified: 2 });
    expect(pauses).toHaveLength(2);
  });
  it('waits out a rate limit the server reports in the tool result and resumes at the same cursor', async () => {
    const server = createFakeVerifyServer({
      pages: [
        { sources: 20, nextCursor: 'cursor-1' },
        { sources: 5, nextCursor: null },
      ],
      refusedCalls: [2],
    });
    const pauses: number[] = [];
    const report = await runVerify({
      session: SESSION,
      fetcher: server.fetcher,
      boxSlug: 'work-vault',
      dryRun: false,
      includeUnrecorded: false,
      progress: SILENT_PROGRESS,
      pause: async ({ milliseconds }) => {
        pauses.push(milliseconds);
      },
    });
    expect(report).toMatchObject({ pages: 2, sources: 25, verified: 25 });
    expect(server.requests.map((request) => request.cursor)).toEqual([null, 'cursor-1', 'cursor-1']);
    expect(pauses).toEqual([RATE_LIMIT_RETRY_SECONDS * MILLISECONDS_PER_SECOND]);
  });

  it('gives up after a bounded number of rate-limit waits', async () => {
    const refusedCalls = Array.from({ length: VERIFY_RATE_LIMIT_MAX_WAITS + 2 }, (_, index) => index + 1);
    const server = createFakeVerifyServer({ pages: [{ sources: 1, nextCursor: null }], refusedCalls });
    await expect(
      runVerify({
        session: SESSION,
        fetcher: server.fetcher,
        boxSlug: 'work-vault',
        dryRun: false,
        includeUnrecorded: false,
        progress: SILENT_PROGRESS,
        pause: async () => undefined,
      }),
    ).rejects.toThrow('rate limit reached');
    expect(server.requests).toHaveLength(VERIFY_RATE_LIMIT_MAX_WAITS + 1);
  });
});
