import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  constantOwnerTimeZoneOf,
  localDayOf,
  Sensitivity,
  VerificationLanguage,
  VerificationVerdictStatus,
  withSpendCap,
  type Verifier,
} from '@akasha/core';
import { fileSpendLedgerOf } from './file-spend-ledger';
import { benchmarkFileSystemPortsOf } from './benchmark-wiring';

const { fileSystem } = benchmarkFileSystemPortsOf();

const PROVIDER = 'gateway';
const OWNER_TIME_ZONE = 'America/Sao_Paulo';
const FIRST_DAY_MILLISECONDS = Date.parse('2026-12-20T10:00:00.000Z');
const SECOND_DAY_MILLISECONDS = Date.parse('2026-12-21T10:00:00.000Z');
const FIRST_COST_USD = 1.2;
const SECOND_COST_USD = 0.5;
const CAP_USD = 1.5;

function temporaryPath(): string {
  return join(mkdtempSync(join(tmpdir(), 'spend-ledger-')), 'spend.json');
}

describe('fileSpendLedgerOf', () => {
  it('keeps one cumulative total across days and reads the spend file as before', async () => {
    const path = temporaryPath();
    const ledger = fileSpendLedgerOf({ fileSystem, path });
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
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({ spentUsd: FIRST_COST_USD + SECOND_COST_USD, calls: 2 });
  });

  it('refuses on a later day once the cumulative total reaches the cap', async () => {
    const ledger = fileSpendLedgerOf({ fileSystem, path: temporaryPath() });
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
    const path = temporaryPath();
    writeFileSync(path, '{"spentUsd":"x"}');
    await expect(
      fileSpendLedgerOf({ fileSystem, path }).spentOn({
        provider: PROVIDER,
        day: localDayOf({ milliseconds: FIRST_DAY_MILLISECONDS, timeZone: OWNER_TIME_ZONE }),
      }),
    ).rejects.toThrow();
  });
});
