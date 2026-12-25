import { describe, expect, it } from 'vitest';
import { SymlinkPolicy, type FileSystem } from '@akasha/core';
import { createFakeFileSystem } from '../../../libs/core/test/fake-file-system';
import { loadBudget } from './budget';
import { verifierSpendRecorderOf } from './verifier-spend-recorder';

const SPEND_PATH = '/spend.json';

async function temporaryBudget() {
  const fileSystem: FileSystem = createFakeFileSystem({ clock: () => 0 });
  const budget = await loadBudget({ fileSystem, path: SPEND_PATH, capUsd: 2, marginUsd: 0.1 });
  return { fileSystem, budget };
}

describe('verifier spend recorder', () => {
  it('adds each paid call to the budget and persists it', async () => {
    const { fileSystem, budget } = await temporaryBudget();
    const record = verifierSpendRecorderOf({ budget });
    await record({ costUsd: 0.3 });
    await record({ costUsd: 0.2 });
    expect(budget.spentUsd).toBeCloseTo(0.5, 10);
    expect(budget.calls).toBe(2);
    const persisted = await fileSystem.readText({ path: SPEND_PATH, symlinkPolicy: SymlinkPolicy.Follow });
    expect(JSON.parse(persisted)).toEqual({ spentUsd: 0.5, calls: 2 });
  });

  it('rejects a negative cost and leaves the budget unchanged', async () => {
    const { budget } = await temporaryBudget();
    const record = verifierSpendRecorderOf({ budget });
    await expect(record({ costUsd: -1 })).rejects.toThrow('Invalid actual cost: -1');
    expect(budget.spentUsd).toBe(0);
    expect(budget.calls).toBe(0);
  });
});
