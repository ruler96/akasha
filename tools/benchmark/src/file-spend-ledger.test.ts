import { describe, expect, it } from 'vitest';
import {
  constantOwnerTimeZoneOf,
  localDayOf,
  Sensitivity,
  SymlinkPolicy,
  VerificationLanguage,
  VerificationVerdictStatus,
  withSpendCap,
  type FileSystem,
  type Verifier,
} from '@akasha/core';
import { createFakeFileSystem } from '../../../libs/core/test/fake-file-system';
import { writeText } from './file-text';
import { fileSpendLedgerOf } from './file-spend-ledger';

const PROVIDER = 'gateway';
const OWNER_TIME_ZONE = 'America/Sao_Paulo';
const FIRST_DAY_MILLISECONDS = Date.parse('2026-12-20T10:00:00.000Z');
const SECOND_DAY_MILLISECONDS = Date.parse('2026-12-21T10:00:00.000Z');
const FIRST_COST_USD = 1.2;
const SECOND_COST_USD = 0.5;
const CAP_USD = 1.5;
const SPEND_PATH = '/spend.json';

function emptyFileSystem(): FileSystem {
  return createFakeFileSystem({ clock: () => 0 });
}

describe('fileSpendLedgerOf', () => {
  it('keeps one cumulative total across days and reads the spend file as before', async () => {
    const fileSystem = emptyFileSystem();
    const ledger = fileSpendLedgerOf({ fileSystem, path: SPEND_PATH });
    await ledger.record({
      provider: PROVIDER,
      day: localDayOf({ milliseconds: FIRST_DAY_MILLISECONDS, timeZone: OWNER_TIME_ZONE }),
      costUsd: FIRST_COST_USD,
    });
    expect(
      await ledger.spentOn({ provider: PROVIDER, day: localDayOf({ milliseconds: SECOND_DAY_MILLISECONDS, timeZone: OWNER_TIME_ZONE }) }),
    ).toBeCloseTo(FIRST_COST_USD, 10);
    await ledger.record({
      provider: PROVIDER,
      day: localDayOf({ milliseconds: SECOND_DAY_MILLISECONDS, timeZone: OWNER_TIME_ZONE }),
      costUsd: SECOND_COST_USD,
    });
    expect(
      await ledger.spentOn({ provider: PROVIDER, day: localDayOf({ milliseconds: SECOND_DAY_MILLISECONDS, timeZone: OWNER_TIME_ZONE }) }),
    ).toBeCloseTo(FIRST_COST_USD + SECOND_COST_USD, 10);
    const persisted = await fileSystem.readText({ path: SPEND_PATH, symlinkPolicy: SymlinkPolicy.Follow });
    expect(JSON.parse(persisted)).toEqual({ spentUsd: FIRST_COST_USD + SECOND_COST_USD, calls: 2 });
  });

  it('refuses on a later day once the cumulative total reaches the cap', async () => {
    const ledger = fileSpendLedgerOf({ fileSystem: emptyFileSystem(), path: SPEND_PATH });
    const verifier: Verifier = {
      verify: async () => ({
        status: VerificationVerdictStatus.Decided,
        decision: { domains: [], sensitivity: Sensitivity.Personal, injection: false, commitment: false },
      }),
      estimateCostUsd: () => 0,
      costOfUsage: () => 0,
    };
    await ledger.record({
      provider: PROVIDER,
      day: localDayOf({ milliseconds: FIRST_DAY_MILLISECONDS, timeZone: OWNER_TIME_ZONE }),
      costUsd: FIRST_COST_USD,
    });
    await ledger.record({
      provider: PROVIDER,
      day: localDayOf({ milliseconds: SECOND_DAY_MILLISECONDS, timeZone: OWNER_TIME_ZONE }),
      costUsd: SECOND_COST_USD,
    });
    const cappedOnSecondDay = withSpendCap({
      verifier,
      spend: {
        ledger,
        provider: PROVIDER,
        capUsd: CAP_USD,
        clock: { now: () => SECOND_DAY_MILLISECONDS },
        ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: OWNER_TIME_ZONE }),
      },
    });
    expect(await cappedOnSecondDay.verify({ text: 'x', language: VerificationLanguage.Portuguese })).toMatchObject({
      status: VerificationVerdictStatus.Failed,
    });
  });

  it('fails loudly on a corrupted spend file', async () => {
    const fileSystem = emptyFileSystem();
    await writeText({ fileSystem, path: SPEND_PATH, text: '{"spentUsd":"x"}' });
    await expect(
      fileSpendLedgerOf({ fileSystem, path: SPEND_PATH }).spentOn({
        provider: PROVIDER,
        day: localDayOf({ milliseconds: FIRST_DAY_MILLISECONDS, timeZone: OWNER_TIME_ZONE }),
      }),
    ).rejects.toThrow();
  });
});
