import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Domain, systemClock, VerificationLanguage, VERIFICATION_QUESTION_TEXTS } from '@akasha/core';
import {
  buildJevBody,
  decideByJev,
  JevQuestion,
  domainQuestionId,
  runJev,
  typeSafeTransportOf,
  verificationRequestCostUsd,
} from '@akasha/jev-client';
import { VERIFIER_SYSTEM_ONE_URL } from '@akasha/processors';
import { describe, expect, it } from 'vitest';
import { BudgetExhaustedError, loadBudget } from '../budget';
import { ModelOrigin, BenchmarkModel } from '../constants';
import { loadGold } from '../input';
import {
  formatVerifierComparison,
  verifierRowName,
  loadModelGatewayRows,
  runVerifierBenchmark,
  type VerifierPort,
} from '../verifier-benchmark';
import type { BenchmarkRow } from '../model-benchmark';
import { required } from '../required';

const TOKENS_PER_RESPONSE = 1000;
const COST_PER_RESPONSE_USD = (TOKENS_PER_RESPONSE * 0.042) / 1_000_000;

function verifierPortWith({ fetcher }: { fetcher: typeof fetch }): VerifierPort {
  return {
    callVerifier: ({ text, language }) =>
      runJev({
        body: buildJevBody({ text, questionTexts: VERIFICATION_QUESTION_TEXTS[language] }),
        key: 'test-key',
        transport: typeSafeTransportOf({ clock: systemClock, url: VERIFIER_SYSTEM_ONE_URL, fetcher }),
        recordPaidCall: async () => undefined,
      }),
    estimateUsd: ({ text, language }) =>
      verificationRequestCostUsd({ texts: [text], questionTexts: VERIFICATION_QUESTION_TEXTS[language] }),
    decide: decideByJev,
  };
}

function temporaryBudget({ limitUsd }: { limitUsd: number }) {
  return loadBudget({ path: join(mkdtempSync(join(tmpdir(), 'verifier-')), 'spend.json'), capUsd: limitUsd, marginUsd: 0 });
}

function verifierResponse({ complete }: { complete: boolean }): string {
  const answers = {
    ...Object.fromEntries(Object.values(Domain).map((domain) => [domainQuestionId({ domain }), { type: 'noul', noul: 0.1 }])),
    [JevQuestion.Sensitivity]: {
      type: 'choice',
      choice: 'intimate',
      confidence: 1,
      probabilities: { public: 0, personal: 0, intimate: 1, secret: 0 },
    },
    [JevQuestion.Injection]: { type: 'noul', noul: 0.9 },
    [JevQuestion.Commitment]: { type: 'noul', noul: 0.9 },
  };
  const delivered = complete ? answers : { ...answers, [JevQuestion.Injection]: undefined };
  return JSON.stringify({ model: 'jev-1.14.0', answers: delivered, usage: { input_tokens: TOKENS_PER_RESPONSE, output_tokens: 10 } });
}

function simulatedFetch({ complete = true }: { complete?: boolean }): { fetcher: typeof fetch; bodies: string[] } {
  const bodies: string[] = [];
  const fetcher: typeof fetch = async (_, init) => {
    bodies.push(String(init?.body));
    return new Response(verifierResponse({ complete }), { status: 200 });
  };
  return { fetcher, bodies };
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
  const golds = loadGold().slice(0, 3);

  it('makes one request per item and sums the actual cost of the responses', async () => {
    const { fetcher, bodies } = simulatedFetch({});
    const budget = temporaryBudget({ limitUsd: 1 });
    const run = await runVerifierBenchmark({
      golds,
      language: VerificationLanguage.Portuguese,
      budget,
      verifier: verifierPortWith({ fetcher }),
    });
    expect(bodies).toHaveLength(golds.length);
    expect(JSON.parse(required({ value: bodies[0], name: 'first body' })).state).toBe(
      required({ value: golds[0], name: 'first gold' }).groundTruthText,
    );
    expect(run.row.name).toBe(verifierRowName({ language: VerificationLanguage.Portuguese }));
    expect(run.row.origin).toBe(ModelOrigin.Hybrid);
    expect(run.row.invalidJson).toBe(0);
    expect(run.row.totalCostUsd).toBeCloseTo(COST_PER_RESPONSE_USD * golds.length, 10);
    expect(budget.spentUsd).toBeCloseTo(COST_PER_RESPONSE_USD * golds.length, 10);
    expect(budget.calls).toBe(golds.length);
    expect(run.items).toHaveLength(golds.length);
  });

  it('counts as invalid the item whose response lacks some questions', async () => {
    const { fetcher } = simulatedFetch({ complete: false });
    const run = await runVerifierBenchmark({
      golds,
      language: VerificationLanguage.English,
      budget: temporaryBudget({ limitUsd: 1 }),
      verifier: verifierPortWith({ fetcher }),
    });
    expect(run.row.invalidJson).toBe(golds.length);
    expect(run.items.every((item) => item.invalid)).toBe(true);
  });

  it('refuses the call that would cross the cap without making the request', async () => {
    const { fetcher, bodies } = simulatedFetch({});
    await expect(
      runVerifierBenchmark({
        golds,
        language: VerificationLanguage.Portuguese,
        budget: temporaryBudget({ limitUsd: 1e-9 }),
        verifier: verifierPortWith({ fetcher }),
      }),
    ).rejects.toThrow(BudgetExhaustedError);
    expect(bodies).toHaveLength(0);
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
    const rows = loadModelGatewayRows({ path, names: [BenchmarkModel.GlmFlash] });
    expect(rows.map((item) => item.name)).toEqual([BenchmarkModel.GlmFlash]);
    const table = formatVerifierComparison({ rows });
    expect(table.split('\n')).toHaveLength(3);
    expect(table).toContain('0.836');
    expect(table).toContain(BenchmarkModel.GlmFlash);
  });
});
