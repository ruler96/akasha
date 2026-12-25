import { describe, expect, it } from 'vitest';
import { SymlinkPolicy, type FileSystem } from '@akasha/core';
import { createFakeFileSystem } from '../../../libs/core/test/fake-file-system';
import { BudgetExhaustedError, loadBudget, recordSpend, requireBalance } from './budget';
import { writeText } from './file-text';

const SPEND_PATH = '/spend.json';
const CAP_USD = 2;
const MARGIN_USD = 0.1;

function emptyFileSystem(): FileSystem {
  return createFakeFileSystem({ clock: () => 0 });
}

describe('budget', () => {
  it('limits the spend to the cap minus the margin', async () => {
    const budget = await loadBudget({ fileSystem: emptyFileSystem(), path: SPEND_PATH, capUsd: CAP_USD, marginUsd: MARGIN_USD });
    expect(budget.limitUsd).toBeCloseTo(1.9, 10);
  });

  it('refuses the call that would cross the limit and accepts the one that fits', async () => {
    const budget = await loadBudget({ fileSystem: emptyFileSystem(), path: SPEND_PATH, capUsd: CAP_USD, marginUsd: MARGIN_USD });
    await recordSpend({ budget, costUsd: 1.8 });
    expect(() => requireBalance({ budget, estimateUsd: 0.05 })).not.toThrow();
    expect(() => requireBalance({ budget, estimateUsd: 0.11 })).toThrow(BudgetExhaustedError);
  });

  it('persists the spend on every call and resumes where it stopped', async () => {
    const fileSystem = emptyFileSystem();
    const budget = await loadBudget({ fileSystem, path: SPEND_PATH, capUsd: CAP_USD, marginUsd: MARGIN_USD });
    await recordSpend({ budget, costUsd: 0.3 });
    await recordSpend({ budget, costUsd: 0.2 });
    const persisted = await fileSystem.readText({ path: SPEND_PATH, symlinkPolicy: SymlinkPolicy.Follow });
    expect(JSON.parse(persisted)).toEqual({ spentUsd: 0.5, calls: 2 });
    const resumed = await loadBudget({ fileSystem, path: SPEND_PATH, capUsd: CAP_USD, marginUsd: MARGIN_USD });
    expect(resumed.spentUsd).toBe(0.5);
    expect(resumed.calls).toBe(2);
  });

  it('fails loudly on a corrupted spend file', async () => {
    const fileSystem = emptyFileSystem();
    await writeText({ fileSystem, path: SPEND_PATH, text: '{"spentUsd":"x"}' });
    await expect(loadBudget({ fileSystem, path: SPEND_PATH, capUsd: CAP_USD, marginUsd: MARGIN_USD })).rejects.toThrow();
  });

  it('rejects a negative or non-numeric cost', async () => {
    const budget = await loadBudget({ fileSystem: emptyFileSystem(), path: SPEND_PATH, capUsd: CAP_USD, marginUsd: MARGIN_USD });
    await expect(recordSpend({ budget, costUsd: -1 })).rejects.toThrow('Invalid');
    await expect(recordSpend({ budget, costUsd: Number.NaN })).rejects.toThrow('Invalid');
  });
});
