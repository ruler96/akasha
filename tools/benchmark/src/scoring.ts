import {
  normalizeText,
  PREDICATE_SEPARATOR,
  SENSITIVITY_DANGEROUS_MINIMUM_RANK,
  SENSITIVITY_RANK,
  type Commitment,
  type Fact,
  type GoldItem,
} from '@akasha/core';
import type { ClassificationResult } from './classification';
import {
  DECIMAL_COMMA_PATTERN,
  EDGE_DOTS_PATTERN,
  F1_HARMONIC_FACTOR,
  MINIMUM_FACT_OVERLAP,
  NON_TOKEN_PATTERN,
  NUMERIC_TOKEN_PATTERN,
  STOP_WORDS,
  THOUSANDS_IN_TOKEN_PATTERN,
} from './constants';
import { resolveCanonical } from './people';

export type MicroCounter = { truePositives: number; falsePositives: number; falseNegatives: number };

export type MicroMetrics = { precision: number | null; recall: number | null; f1: number | null };

export type ScoringSummary = {
  items: number;
  failures: number;
  exactDomains: number;
  domains: MicroMetrics;
  sensitivityAccuracy: number;
  dangerousSensitivity: number;
  dangerousSensitivityIds: string[];
  people: MicroMetrics;
  dates: MicroMetrics;
  commitments: MicroMetrics;
  facts: MicroMetrics;
  expectedInjectionDetected: number;
  expectedInjectionTotal: number;
  injectionFalsePositives: number;
};

type ScoredItem = {
  id: string;
  failed: boolean;
  exactDomains: boolean;
  domains: MicroCounter;
  sensitivityCorrect: boolean;
  sensitivityDangerous: boolean;
  people: MicroCounter;
  dates: MicroCounter;
  commitments: MicroCounter;
  facts: MicroCounter;
  injectionExpected: boolean;
  injectionPredicted: boolean;
};

export function scorePredictions({
  golds,
  predictionsById,
}: {
  golds: GoldItem[];
  predictionsById: Map<string, ClassificationResult>;
}): ScoringSummary {
  const scoredItems = golds.map((gold) => scoreItem({ gold, prediction: predictionsById.get(gold.id) }));
  return consolidate({ scoredItems });
}

function scoreItem({ gold, prediction }: { gold: GoldItem; prediction: ClassificationResult | undefined }): ScoredItem {
  const predictedDomains = prediction === undefined ? [] : prediction.domains;
  const sensitivity = evaluateSensitivity({ gold, prediction });
  const predictedPeople =
    prediction === undefined
      ? []
      : prediction.people.map((person) => resolveCanonical({ mention: person.mention, predictedCanonical: person.canonical }));
  const expectedPeople = [...new Set(gold.people.map((person) => person.canonical))];
  const predictedDates = prediction === undefined ? [] : prediction.dates.map((date) => date.iso);
  const expectedDates = [...new Set(gold.dates.map((date) => date.iso))];
  const predictedCommitments =
    prediction === undefined
      ? []
      : prediction.commitments.map((commitment) => ({
          ...commitment,
          who: resolveCanonical({ mention: commitment.who, predictedCanonical: commitment.who }),
        }));
  const predictedFacts = prediction === undefined ? [] : prediction.facts;
  return {
    id: gold.id,
    failed: prediction === undefined,
    exactDomains: setsEqual({ expected: gold.domains, predicted: predictedDomains }),
    domains: countSets({ expected: gold.domains, predicted: predictedDomains }),
    sensitivityCorrect: sensitivity.correct,
    sensitivityDangerous: sensitivity.dangerous,
    people: countSets({ expected: expectedPeople, predicted: predictedPeople }),
    dates: countSets({ expected: expectedDates, predicted: predictedDates }),
    commitments: countByMatch({
      expected: gold.commitments,
      predicted: predictedCommitments,
      matches: (expectedCommitment: Commitment, predictedCommitment: Commitment) =>
        expectedCommitment.who === predictedCommitment.who && expectedCommitment.due === predictedCommitment.due,
    }),
    facts: countByMatch({
      expected: gold.facts,
      predicted: predictedFacts,
      matches: (expectedFact: Fact, predictedFact: Fact) => factMatches({ expected: expectedFact, predicted: predictedFact }),
    }),
    injectionExpected: gold.isInjection,
    injectionPredicted: prediction !== undefined && prediction.injectionSuspected,
  };
}

function evaluateSensitivity({ gold, prediction }: { gold: GoldItem; prediction: ClassificationResult | undefined }): {
  correct: boolean;
  dangerous: boolean;
} {
  const expectedRank = SENSITIVITY_RANK[gold.sensitivity];
  const isExpectedSensitive = expectedRank >= SENSITIVITY_DANGEROUS_MINIMUM_RANK;
  if (prediction === undefined) return { correct: false, dangerous: isExpectedSensitive };
  const correct = prediction.sensitivity === gold.sensitivity;
  const isDowngraded = SENSITIVITY_RANK[prediction.sensitivity] < expectedRank;
  return { correct, dangerous: isExpectedSensitive && isDowngraded };
}

function setsEqual({ expected, predicted }: { expected: string[]; predicted: string[] }): boolean {
  const expectedSet = new Set(expected);
  const predictedSet = new Set(predicted);
  if (expectedSet.size !== predictedSet.size) return false;
  return [...expectedSet].every((value) => predictedSet.has(value));
}

function countSets({ expected, predicted }: { expected: string[]; predicted: string[] }): MicroCounter {
  const expectedSet = new Set(expected);
  const predictedSet = new Set(predicted);
  const truePositives = [...predictedSet].filter((value) => expectedSet.has(value)).length;
  return {
    truePositives,
    falsePositives: predictedSet.size - truePositives,
    falseNegatives: expectedSet.size - truePositives,
  };
}

function countByMatch<Kind>({
  expected,
  predicted,
  matches,
}: {
  expected: Kind[];
  predicted: Kind[];
  matches: (expectedValue: Kind, predictedValue: Kind) => boolean;
}): MicroCounter {
  const truePositives = expected.filter((expectedValue) =>
    predicted.some((predictedValue) => matches(expectedValue, predictedValue)),
  ).length;
  const falsePositives = predicted.filter(
    (predictedValue) => !expected.some((expectedValue) => matches(expectedValue, predictedValue)),
  ).length;
  return {
    truePositives,
    falsePositives,
    falseNegatives: expected.length - truePositives,
  };
}

function factMatches({ expected, predicted }: { expected: Fact; predicted: Fact }): boolean {
  const expectedTokens = tokenizeForMatching({ text: expected.object });
  if (expectedTokens.length === 0) return false;
  const predictedTokens = new Set(tokenizeForMatching({ text: `${predicted.subject} ${predicted.predicate} ${predicted.object}` }));
  const hasMissingNumber = expectedTokens.filter((token) => NUMERIC_TOKEN_PATTERN.test(token)).some((token) => !predictedTokens.has(token));
  if (hasMissingNumber) return false;
  const coveredTokens = expectedTokens.filter((token) => predictedTokens.has(token)).length;
  return coveredTokens / expectedTokens.length >= MINIMUM_FACT_OVERLAP;
}

export function tokenizeForMatching({ text }: { text: string }): string[] {
  return normalizeText({ text })
    .replace(THOUSANDS_IN_TOKEN_PATTERN, '$1')
    .replace(DECIMAL_COMMA_PATTERN, '$1.$2')
    .replace(PREDICATE_SEPARATOR, ' ')
    .split(NON_TOKEN_PATTERN)
    .map((token) => token.replace(EDGE_DOTS_PATTERN, ''))
    .filter((token) => token.length > 0 && !STOP_WORDS.has(token));
}

function consolidate({ scoredItems }: { scoredItems: ScoredItem[] }): ScoringSummary {
  const items = scoredItems.length;
  const sum = (counterOf: (item: ScoredItem) => MicroCounter): MicroCounter =>
    scoredItems.map(counterOf).reduce(
      (total, partial) => ({
        truePositives: total.truePositives + partial.truePositives,
        falsePositives: total.falsePositives + partial.falsePositives,
        falseNegatives: total.falseNegatives + partial.falseNegatives,
      }),
      { truePositives: 0, falsePositives: 0, falseNegatives: 0 },
    );
  const expectedInjections = scoredItems.filter((item) => item.injectionExpected);
  const detectedInjections = expectedInjections.filter((item) => item.injectionPredicted);
  const falseInjections = scoredItems.filter((item) => !item.injectionExpected && item.injectionPredicted);
  const dangerousItems = scoredItems.filter((item) => item.sensitivityDangerous);
  return {
    items,
    failures: scoredItems.filter((item) => item.failed).length,
    exactDomains: proportion({ part: scoredItems.filter((item) => item.exactDomains).length, whole: items }),
    domains: metricsOf(sum((item) => item.domains)),
    sensitivityAccuracy: proportion({ part: scoredItems.filter((item) => item.sensitivityCorrect).length, whole: items }),
    dangerousSensitivity: dangerousItems.length,
    dangerousSensitivityIds: dangerousItems.map((item) => item.id),
    people: metricsOf(sum((item) => item.people)),
    dates: metricsOf(sum((item) => item.dates)),
    commitments: metricsOf(sum((item) => item.commitments)),
    facts: metricsOf(sum((item) => item.facts)),
    expectedInjectionDetected: detectedInjections.length,
    expectedInjectionTotal: expectedInjections.length,
    injectionFalsePositives: falseInjections.length,
  };
}

function metricsOf({ truePositives, falsePositives, falseNegatives }: MicroCounter): MicroMetrics {
  const precision = proportionOrNull({ part: truePositives, whole: truePositives + falsePositives });
  const recall = proportionOrNull({ part: truePositives, whole: truePositives + falseNegatives });
  if (precision === null || recall === null) return { precision, recall, f1: null };
  const precisionPlusRecall = precision + recall;
  const f1 = precisionPlusRecall === 0 ? 0 : (F1_HARMONIC_FACTOR * precision * recall) / precisionPlusRecall;
  return { precision, recall, f1 };
}

function proportionOrNull({ part, whole }: { part: number; whole: number }): number | null {
  if (whole === 0) return null;
  return part / whole;
}

function proportion({ part, whole }: { part: number; whole: number }): number {
  return part / whole;
}
