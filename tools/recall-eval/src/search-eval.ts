import { RestrictionGroup } from './constants';
import { checkQuestionIndex, type QuestionIndexCheck } from './index-check';
import { fuseRankings, goldRankOf, summarizeQuestions, type Metrics, type RankedQuestion } from './metrics';
import type { GoldEntry, Question } from './questions';
import type { SearchRunner } from './search-runner';
import { mapSequentially } from './sequence';
import type { SearchStrategy } from './strategies';

export type QuestionOutcome = { id: string; category: string; restricted: boolean; queries: number; goldRank: number | null; gold: number };

export type StrategyReport = {
  name: string;
  applicable: number;
  overall: Metrics;
  byCategory: Record<string, Metrics>;
  byRestriction: Record<RestrictionGroup, Metrics>;
  questions: QuestionOutcome[];
};

export type IndexReport = {
  questions: number;
  terms: number;
  termSourcePairs: number;
  inTextMatched: number;
  inTextMissed: number;
  inTextCapped: number;
  absentFromText: number;
  absentMatched: number;
  absentInflected: number;
  questionsWithMissedTerms: number;
  perQuestion: QuestionIndexCheck[];
};

export type EvalReport = {
  evaluated: number;
  withoutGold: number;
  strategies: StrategyReport[];
  index: IndexReport;
};

type Entry = { outcome: QuestionOutcome; ranked: RankedQuestion };

function metricsOf({ entries }: { entries: Entry[] }): Metrics {
  return summarizeQuestions({ questions: entries.map(({ ranked }) => ranked) });
}

function byCategoryOf({ entries }: { entries: Entry[] }): Record<string, Metrics> {
  const categories = [...new Set(entries.map(({ outcome }) => outcome.category))].sort();
  return Object.fromEntries(
    categories.map((category) => [category, metricsOf({ entries: entries.filter(({ outcome }) => outcome.category === category) })]),
  );
}

function goldOf({ goldById, id }: { goldById: Map<string, string[]>; id: string }): string[] {
  const gold = goldById.get(id);
  if (gold === undefined) throw new Error(`Question ${id} has no gold entry`);
  return gold;
}

async function entryOf({
  strategy,
  question,
  gold,
  runner,
}: {
  strategy: SearchStrategy;
  question: Question;
  gold: string[];
  runner: SearchRunner;
}): Promise<Entry> {
  const queries = strategy.queriesOf({ question: question.question });
  const ranking = fuseRankings({
    rankings: await Promise.all(queries.map((terms) => runner.search({ terms, question: question.question }))),
  });
  const { id, category, restricted } = question;
  return {
    outcome: { id, category, restricted, queries: queries.length, goldRank: goldRankOf({ ranking, gold }), gold: gold.length },
    ranked: { ranking, gold },
  };
}

async function runStrategy({
  strategy,
  questions,
  goldById,
  runner,
}: {
  strategy: SearchStrategy;
  questions: Question[];
  goldById: Map<string, string[]>;
  runner: SearchRunner;
}): Promise<StrategyReport> {
  const entries = await mapSequentially({
    items: questions,
    work: (question) => entryOf({ strategy, question, gold: goldOf({ goldById, id: question.id }), runner }),
  });
  return {
    name: strategy.name,
    applicable: entries.filter(({ outcome }) => outcome.queries > 0).length,
    overall: metricsOf({ entries }),
    byCategory: byCategoryOf({ entries }),
    byRestriction: {
      [RestrictionGroup.Restricted]: metricsOf({ entries: entries.filter(({ outcome }) => outcome.restricted) }),
      [RestrictionGroup.Unrestricted]: metricsOf({ entries: entries.filter(({ outcome }) => !outcome.restricted) }),
    },
    questions: entries.map(({ outcome }) => outcome),
  };
}

function sumOf({ checks, pick }: { checks: QuestionIndexCheck[]; pick: (check: QuestionIndexCheck) => number }): number {
  return checks.reduce((total, check) => total + pick(check), 0);
}

function indexReportOf({ checks }: { checks: QuestionIndexCheck[] }): IndexReport {
  return {
    questions: checks.length,
    terms: sumOf({ checks, pick: (check) => check.terms }),
    termSourcePairs: sumOf({ checks, pick: (check) => check.termSourcePairs }),
    inTextMatched: sumOf({ checks, pick: (check) => check.inTextMatched }),
    inTextMissed: sumOf({ checks, pick: (check) => check.inTextMissed }),
    inTextCapped: sumOf({ checks, pick: (check) => check.inTextCapped }),
    absentFromText: sumOf({ checks, pick: (check) => check.absentFromText }),
    absentMatched: sumOf({ checks, pick: (check) => check.absentMatched }),
    absentInflected: sumOf({ checks, pick: (check) => check.absentInflected }),
    questionsWithMissedTerms: checks.filter((check) => check.inTextMissed > 0).length,
    perQuestion: checks,
  };
}

export async function runSearchEval({
  questions,
  gold,
  runner,
  strategies,
}: {
  questions: Question[];
  gold: GoldEntry[];
  runner: SearchRunner;
  strategies: SearchStrategy[];
}): Promise<EvalReport> {
  const goldById = new Map(gold.map((entry) => [entry.id, entry.goldSourceIds]));
  const evaluable = questions.filter((question) => goldOf({ goldById, id: question.id }).length > 0);
  const strategyReports = await mapSequentially({
    items: strategies,
    work: (strategy) => runStrategy({ strategy, questions: evaluable, goldById, runner }),
  });
  const checks = await mapSequentially({
    items: evaluable,
    work: (question) =>
      checkQuestionIndex({ id: question.id, question: question.question, gold: goldOf({ goldById, id: question.id }), runner }),
  });
  return {
    evaluated: evaluable.length,
    withoutGold: questions.length - evaluable.length,
    strategies: strategyReports,
    index: indexReportOf({ checks }),
  };
}
