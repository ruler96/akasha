import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { keyMetrics, loadReference, qualityOf } from './model-benchmark';
import { RULES_REFERENCE_PATH } from './paths';
import { buildRulesBaselineReport } from './rules-baseline';
import { fixtureFileSystemOf, fixtureGoldsOf } from '../test/fixture-file-system';

const fixtureGolds = await fixtureGoldsOf();

describe('rules baseline', () => {
  const report = buildRulesBaselineReport({ golds: fixtureGolds });
  const recorded = JSON.parse(readFileSync(RULES_REFERENCE_PATH, 'utf8')) as typeof report;

  it('reproduces the quality and dangerous errors recorded in results/rules.json', async () => {
    const reference = await loadReference({
      fileSystem: await fixtureFileSystemOf({ paths: [RULES_REFERENCE_PATH] }),
      path: RULES_REFERENCE_PATH,
      name: 'rules',
    });
    if (reference === null) throw new Error('Rules reference missing');
    const metrics = keyMetrics({ summary: report.metrics });
    expect(qualityOf({ metrics })).toBeCloseTo(reference.quality, 12);
    expect(report.metrics.dangerousSensitivity).toBe(recorded.metrics.dangerousSensitivity);
  });

  it('reproduces every recorded metric', () => {
    expect(report.metrics).toEqual(recorded.metrics);
  });

  it('classifies every gold item without calls or cost', () => {
    expect(report.items).toBe(recorded.items);
    expect(report.calls).toBe(0);
    expect(report.computedListCostUsd).toBe(0);
    expect(report.predictions.map((prediction) => prediction.id)).toEqual(recorded.predictions.map((prediction) => prediction.id));
  });
});
