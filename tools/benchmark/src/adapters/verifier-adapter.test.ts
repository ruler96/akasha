import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  Sensitivity,
  VerificationDecodeStatus,
  VerificationLanguage,
  type VerificationAnswerCaller,
  type VerificationDecision,
} from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { BudgetExhaustedError, loadBudget } from '../budget';
import { ModelOrigin, BenchmarkModel } from '../constants';
import { loadGold } from '../input';
import { formatVerifierComparison, verifierRowName, loadModelGatewayRows, runVerifierBenchmark } from '../verifier-benchmark';
import { VERIFIER_STRATEGY_NAME } from './verifier-adapter';

import { required } from '../required';
import type { BenchmarkRow } from '../types/model-benchmark.types';
import { nodeFileSystemOf } from './node-file-system-adapter';

const fileSystem = nodeFileSystemOf();

const COST_PER_RESPONSE_USD = 0.00004;
const DECIDED: VerificationDecision = { domains: [], sensitivity: Sensitivity.Public, injection: false, commitment: false };

function answerCallerWith({ complete, texts }: { complete: boolean; texts: string[] }): VerificationAnswerCaller {
  return {
    call: async ({ text }) => {
      texts.push(text);
      return { answers: { complete }, costUsd: COST_PER_RESPONSE_USD, durationMs: 1 };
    },
    estimateCostUsd: () => COST_PER_RESPONSE_USD,
    decode: ({ answers }) => {
      if (answers.complete !== true) return { status: VerificationDecodeStatus.Undecodable, detail: 'incomplete answers' };
      return { status: VerificationDecodeStatus.Decoded, decision: DECIDED };
    },
  };
}

function temporaryBudget({ limitUsd }: { limitUsd: number }) {
  return loadBudget({ fileSystem, path: join(mkdtempSync(join(tmpdir(), 'verifier-')), 'spend.json'), capUsd: limitUsd, marginUsd: 0 });
}

function row({ name, domainsF1 }: { name: string; domainsF1: number }): BenchmarkRow {
  return {
    name,
    origin: ModelOrigin.Chinese,
    runs: 1,
    quality: 0.5,
    domainsF1,
    sensitivityAccuracy: 0.5,
    dangerous: 2,
    peopleF1: 0.5,
    datesF1: 0.5,
    commitmentsRecall: 0.5,
    factsRecall: 0.5,
    injectionDetected: 1,
    invalidJson: 0,
    batchLatencyP50Ms: 100,
    totalCostUsd: 0.1,
    costPerThousandItemsUsd: 0.2,
  };
}

describe('runVerifierBenchmark', () => {
  const golds = loadGold({ fileSystem }).slice(0, 3);

  it('makes one request per item and sums the actual cost of the responses', async () => {
    const texts: string[] = [];
    const budget = temporaryBudget({ limitUsd: 1 });
    const run = await runVerifierBenchmark({
      golds,
      language: VerificationLanguage.Portuguese,
      strategyName: VERIFIER_STRATEGY_NAME,
      budget,
      verifier: answerCallerWith({ complete: true, texts }),
    });
    expect(texts).toEqual(golds.map((gold) => required({ value: gold, name: 'gold' }).groundTruthText));
    expect(run.row.name).toBe(verifierRowName({ language: VerificationLanguage.Portuguese, strategyName: VERIFIER_STRATEGY_NAME }));
    expect(run.row.origin).toBe(ModelOrigin.Hybrid);
    expect(run.row.invalidJson).toBe(0);
    expect(run.row.totalCostUsd).toBeCloseTo(COST_PER_RESPONSE_USD * golds.length, 10);
    expect(budget.spentUsd).toBeCloseTo(COST_PER_RESPONSE_USD * golds.length, 10);
    expect(budget.calls).toBe(golds.length);
    expect(run.items).toHaveLength(golds.length);
  });

  it('counts as invalid the item whose response lacks some questions', async () => {
    const run = await runVerifierBenchmark({
      golds,
      language: VerificationLanguage.English,
      strategyName: VERIFIER_STRATEGY_NAME,
      budget: temporaryBudget({ limitUsd: 1 }),
      verifier: answerCallerWith({ complete: false, texts: [] }),
    });
    expect(run.row.invalidJson).toBe(golds.length);
    expect(run.items.every((item) => item.invalid)).toBe(true);
  });

  it('refuses the call that would cross the cap without making the request', async () => {
    const texts: string[] = [];
    await expect(
      runVerifierBenchmark({
        golds,
        language: VerificationLanguage.Portuguese,
        strategyName: VERIFIER_STRATEGY_NAME,
        budget: temporaryBudget({ limitUsd: 1e-9 }),
        verifier: answerCallerWith({ complete: true, texts }),
      }),
    ).rejects.toThrow(BudgetExhaustedError);
    expect(texts).toHaveLength(0);
  });
});

describe('comparison', () => {
  it('loads only the compared models from the OpenRouter benchmark and formats the table', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'verifier-')), 'benchmark.json');
    writeFileSync(
      path,
      JSON.stringify({
        rows: [row({ name: BenchmarkModel.GlmFlash, domainsF1: 0.836 }), row({ name: BenchmarkModel.GptNano, domainsF1: 0.1 })],
      }),
    );
    const rows = loadModelGatewayRows({ fileSystem, path, names: [BenchmarkModel.GlmFlash] });
    expect(rows.map((item) => item.name)).toEqual([BenchmarkModel.GlmFlash]);
    const table = formatVerifierComparison({ rows });
    expect(table.split('\n')).toHaveLength(3);
    expect(table).toContain('0.836');
    expect(table).toContain(BenchmarkModel.GlmFlash);
  });
});
