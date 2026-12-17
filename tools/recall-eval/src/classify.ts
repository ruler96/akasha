import { containsTerm, normalizeText, tokenize, Tool } from '@akasha/core';
import { z } from 'zod';
import { FailureCause, MILLISECONDS_PER_SECOND } from './constants';
import type { GoldEntry } from './questions';
import type { TraceEntry } from './trace-log';

export const scoreSchema = z.looseObject({ id: z.string(), arm: z.string(), score: z.number(), category: z.string() });

export type Score = z.infer<typeof scoreSchema>;

export type ClassifiedQuestion = {
  id: string;
  category: string;
  score: number;
  cause: FailureCause;
  goldRank: number | null;
  opened: boolean;
  calls: number;
  searches: number;
  reads: number;
  queriesTried: number;
  queriesFullyInGoldText: number;
  wallSeconds: number;
  queries?: string[][];
};

export type ClassificationSummary = {
  failed: number;
  byCause: Record<string, number>;
  byCategory: Record<string, Record<string, number>>;
  meanCalls: number;
  meanWallSeconds: number;
};

function queriesOf({ args }: { args: Record<string, unknown> }): string[][] {
  const { terms, query, queries } = args;
  const termsQuery = Array.isArray(terms)
    ? [terms.filter((term): term is string => typeof term === 'string').flatMap((term) => tokenize({ text: term }))]
    : [];
  const textQuery = typeof query === 'string' ? [tokenize({ text: query })] : [];
  const listed = Array.isArray(queries)
    ? queries.map((entry) => tokenize({ text: Array.isArray(entry) ? entry.join(' ') : String(entry) }))
    : [];
  return [...termsQuery, ...textQuery, ...listed].filter((words) => words.length > 0);
}

function wallSecondsOf({ entries }: { entries: TraceEntry[] }): number {
  const instants = entries.map((entry) => Date.parse(entry.at)).sort((left, right) => left - right);
  const first = instants[0];
  const last = instants[instants.length - 1];
  if (first === undefined || last === undefined) return 0;
  return (last - first) / MILLISECONDS_PER_SECOND;
}

function goldRankIn({ searches, gold }: { searches: TraceEntry[]; gold: string[] }): number | null {
  const ranks = searches.map((entry) => entry.sourceIds.findIndex((sourceId) => gold.includes(sourceId)) + 1).filter((rank) => rank > 0);
  return ranks.length === 0 ? null : Math.min(...ranks);
}

function causeOf({
  hasTrace,
  opened,
  goldRank,
  shownRankCutoff,
  queriesFullyInGoldText,
}: {
  hasTrace: boolean;
  opened: boolean;
  goldRank: number | null;
  shownRankCutoff: number;
  queriesFullyInGoldText: number;
}): FailureCause {
  if (!hasTrace) return FailureCause.NoTrace;
  const isShown = opened || (goldRank !== null && goldRank <= shownRankCutoff);
  if (isShown) return FailureCause.Reading;
  if (goldRank !== null) return FailureCause.Rank;
  if (queriesFullyInGoldText > 0) return FailureCause.Index;
  return FailureCause.Query;
}

export function classifyQuestion({
  score,
  gold,
  entries,
  goldTexts,
  shownRankCutoff,
  includeQueries,
}: {
  score: Score;
  gold: GoldEntry;
  entries: TraceEntry[];
  goldTexts: Map<string, string>;
  shownRankCutoff: number;
  includeQueries: boolean;
}): ClassifiedQuestion {
  const searches = entries.filter((entry) => entry.tool === Tool.Search);
  const reads = entries.filter((entry) => entry.tool === Tool.ReadSource || entry.tool === Tool.ReadSources);
  const opened = reads.some((entry) => entry.sourceIds.some((sourceId) => gold.goldSourceIds.includes(sourceId)));
  const goldRank = goldRankIn({ searches, gold: gold.goldSourceIds });
  const queries = searches.flatMap((entry) => queriesOf({ args: entry.args }));
  const normalizedTexts = gold.goldSourceIds.map((sourceId) => {
    const text = goldTexts.get(sourceId);
    if (text === undefined) throw new Error(`No text for gold source ${sourceId}`);
    return normalizeText({ text });
  });
  const isFullyInText = (words: string[]): boolean =>
    normalizedTexts.some((normalizedText) => words.every((term) => containsTerm({ normalizedText, term })));
  const queriesFullyInGoldText = queries.filter(isFullyInText).length;
  const hasGold = gold.goldSourceIds.length > 0;
  const cause = hasGold
    ? causeOf({ hasTrace: entries.length > 0, opened, goldRank, shownRankCutoff, queriesFullyInGoldText })
    : FailureCause.NoGold;
  return {
    id: score.id,
    category: score.category,
    score: score.score,
    cause,
    goldRank,
    opened,
    calls: entries.length,
    searches: searches.length,
    reads: reads.length,
    queriesTried: queries.length,
    queriesFullyInGoldText,
    wallSeconds: wallSecondsOf({ entries }),
    ...(includeQueries ? { queries } : {}),
  };
}

function countBy({ values }: { values: string[] }): Record<string, number> {
  return values.reduce<Record<string, number>>(
    (counts, value) => ({ ...counts, [value]: (counts[value] === undefined ? 0 : counts[value]) + 1 }),
    {},
  );
}

export function summarizeClassification({ classified }: { classified: ClassifiedQuestion[] }): ClassificationSummary {
  const categories = [...new Set(classified.map((item) => item.category))].sort();
  const total = (pick: (item: ClassifiedQuestion) => number): number => classified.reduce((sum, item) => sum + pick(item), 0);
  return {
    failed: classified.length,
    byCause: countBy({ values: classified.map((item) => item.cause) }),
    byCategory: Object.fromEntries(
      categories.map((category) => [
        category,
        countBy({ values: classified.filter((item) => item.category === category).map((item) => item.cause) }),
      ]),
    ),
    meanCalls: classified.length === 0 ? 0 : total((item) => item.calls) / classified.length,
    meanWallSeconds: classified.length === 0 ? 0 : total((item) => item.wallSeconds) / classified.length,
  };
}

export function classifyFailures({
  scores,
  gold,
  trace,
  goldTexts,
  arm,
  passingScore,
  shownRankCutoff,
  includeQueries,
}: {
  scores: Score[];
  gold: GoldEntry[];
  trace: TraceEntry[];
  goldTexts: Map<string, string>;
  arm: string;
  passingScore: number;
  shownRankCutoff: number;
  includeQueries: boolean;
}): ClassifiedQuestion[] {
  return scores
    .filter((score) => score.arm === arm && score.score < passingScore)
    .map((score) => {
      const entry = gold.find((candidate) => candidate.id === score.id);
      if (entry === undefined) throw new Error(`Question ${score.id} has no gold entry`);
      const entries = trace.filter((item) => item.question === score.id);
      return classifyQuestion({ score, gold: entry, entries, goldTexts, shownRankCutoff, includeQueries });
    });
}
