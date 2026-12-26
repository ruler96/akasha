import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadBudget } from './budget';
import { verifierSpendRecorderOf } from './verifier-spend-recorder';
import { benchmarkFileSystemPortsOf } from './benchmark-wiring';

const { fileSystem } = benchmarkFileSystemPortsOf();

function temporaryBudget() {
  const path = join(mkdtempSync(join(tmpdir(), 'verifier-recorder-')), 'spend.json');
  return { path, budget: loadBudget({ fileSystem, path, capUsd: 2, marginUsd: 0.1 }) };
}

describe('verifier spend recorder', () => {
  it('adds each paid call to the budget and persists it', async () => {
    const { path, budget } = temporaryBudget();
    const record = verifierSpendRecorderOf({ budget });
    await record({ costUsd: 0.3 });
    await record({ costUsd: 0.2 });
    expect(budget.spentUsd).toBeCloseTo(0.5, 10);
    expect(budget.calls).toBe(2);
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({ spentUsd: 0.5, calls: 2 });
  });

  it('rejects a negative cost and leaves the budget unchanged', async () => {
    const { budget } = temporaryBudget();
    const record = verifierSpendRecorderOf({ budget });
    await expect(record({ costUsd: -1 })).rejects.toThrow('Invalid actual cost: -1');
    expect(budget.spentUsd).toBe(0);
    expect(budget.calls).toBe(0);
  });
});
