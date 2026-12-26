import { MILLISECONDS_PER_SECOND } from '@akasha/client';
import { describe, expect, it } from 'vitest';
import { Command, VERIFY_RATE_LIMIT_MAX_WAITS } from './constants';
import { createFakeVerifyServer, RATE_LIMIT_RETRY_SECONDS } from '../test/fakes/fake-verify-server';
import { parseVerifyCommandLine, runVerify, verifyReportLines } from './verify-command';
import { ProgressUnit, SILENT_PROGRESS } from './progress';
import { DEFAULT_LOCALE, Tool } from '@akasha/core';
import type { ProgressState } from './types/progress.types';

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
      brain: server.brain,
      boxSlug: 'work-vault',
      dryRun: false,
      includeUnrecorded: false,
      progress: SILENT_PROGRESS,
    });
    expect(report).toMatchObject({ pages: 3, sources: 45, verified: 45, unavailable: 0 });
    expect(server.brain.calls.map((call) => call.arguments.cursor)).toEqual([undefined, 'cursor-1', 'cursor-2']);
    expect(
      server.brain.calls.every(
        (call) => call.tool === Tool.VerifySources && call.arguments.boxSlug === 'work-vault' && call.arguments.dryRun === false,
      ),
    ).toBe(true);
    expect(server.brain.calls.every((call) => call.arguments.includeUnrecorded === false)).toBe(true);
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
      brain: server.brain,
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
      brain: server.brain,
      boxSlug: 'work-vault',
      dryRun: false,
      includeUnrecorded: true,
      progress: SILENT_PROGRESS,
    });
    expect(server.brain.calls.map((call) => call.arguments.includeUnrecorded)).toEqual([true]);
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
      brain: server.brain,
      boxSlug: 'work-vault',
      dryRun: true,
      includeUnrecorded: false,
      progress: SILENT_PROGRESS,
    });
    expect(server.brain.calls.every((call) => call.arguments.dryRun === true)).toBe(true);
    expect(report).toMatchObject({ sources: 23, verified: 0 });
    expect(report.estimatedUsd).toBeCloseTo(23 * 0.001, 10);
    expect(verifyReportLines({ report, dryRun: true, locale: DEFAULT_LOCALE })[0]).toContain('23 sources');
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
      brain: server.brain,
      boxSlug: 'work-vault',
      dryRun: false,
      includeUnrecorded: false,
      progress: SILENT_PROGRESS,
      pause: async ({ milliseconds }) => {
        pauses.push(milliseconds);
      },
    });
    expect(report).toMatchObject({ pages: 2, sources: 25, verified: 25 });
    expect(server.brain.calls.map((call) => call.arguments.cursor)).toEqual([undefined, 'cursor-1', 'cursor-1']);
    expect(pauses).toEqual([RATE_LIMIT_RETRY_SECONDS * MILLISECONDS_PER_SECOND]);
  });

  it('gives up after a bounded number of rate-limit waits', async () => {
    const refusedCalls = Array.from({ length: VERIFY_RATE_LIMIT_MAX_WAITS + 2 }, (_, index) => index + 1);
    const server = createFakeVerifyServer({ pages: [{ sources: 1, nextCursor: null }], refusedCalls });
    await expect(
      runVerify({
        brain: server.brain,
        boxSlug: 'work-vault',
        dryRun: false,
        includeUnrecorded: false,
        progress: SILENT_PROGRESS,
        pause: async () => undefined,
      }),
    ).rejects.toThrow('rate limit reached');
    expect(server.brain.calls).toHaveLength(VERIFY_RATE_LIMIT_MAX_WAITS + 1);
  });
});
