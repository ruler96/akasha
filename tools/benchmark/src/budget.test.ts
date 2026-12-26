import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BudgetExhaustedError, loadBudget, recordSpend, requireBalance } from './budget';
import { benchmarkFileSystemPortsOf } from './benchmark-wiring';

const { fileSystem } = benchmarkFileSystemPortsOf();

function temporaryPath(): string {
  return join(fileSystem.makeTemporaryDirectory({ prefix: 'budget-' }), 'spend.json');
}

describe('budget', () => {
  it('limits the spend to the cap minus the margin', () => {
    expect(loadBudget({ fileSystem, path: temporaryPath(), capUsd: 2, marginUsd: 0.1 }).limitUsd).toBeCloseTo(1.9, 10);
  });

  it('refuses the call that would cross the limit and accepts the one that fits', () => {
    const budget = loadBudget({ fileSystem, path: temporaryPath(), capUsd: 2, marginUsd: 0.1 });
    recordSpend({ budget, costUsd: 1.8 });
    expect(() => requireBalance({ budget, estimateUsd: 0.05 })).not.toThrow();
    expect(() => requireBalance({ budget, estimateUsd: 0.11 })).toThrow(BudgetExhaustedError);
  });

  it('persists the spend on every call and resumes where it stopped', () => {
    const path = temporaryPath();
    const budget = loadBudget({ fileSystem, path, capUsd: 2, marginUsd: 0.1 });
    recordSpend({ budget, costUsd: 0.3 });
    recordSpend({ budget, costUsd: 0.2 });
    expect(JSON.parse(fileSystem.readText({ path }))).toEqual({ spentUsd: 0.5, calls: 2 });
    const resumed = loadBudget({ fileSystem, path, capUsd: 2, marginUsd: 0.1 });
    expect(resumed.spentUsd).toBe(0.5);
    expect(resumed.calls).toBe(2);
  });

  it('fails loudly on a corrupted spend file', () => {
    const path = temporaryPath();
    fileSystem.writeText({ path, text: '{"spentUsd":"x"}' });
    expect(() => loadBudget({ fileSystem, path, capUsd: 2, marginUsd: 0.1 })).toThrow();
  });

  it('rejects a negative or non-numeric cost', () => {
    const budget = loadBudget({ fileSystem, path: temporaryPath(), capUsd: 2, marginUsd: 0.1 });
    expect(() => recordSpend({ budget, costUsd: -1 })).toThrow('Invalid');
    expect(() => recordSpend({ budget, costUsd: Number.NaN })).toThrow('Invalid');
  });
});
