import { Tool } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { createFakeMcp, FAKE_ORIGIN } from './fake-mcp';
import { fakeAnswerReader } from '../test/fakes/fake-answer-reader';

import { createGateway } from './gateway';
import { GOLD, QUESTIONS, SOURCES } from './fixtures';
import { markdownOf } from './report';
import { runSearchEval } from './search-eval';
import { createSearchRunner } from './search-runner';
import { BUILT_IN_STRATEGIES } from './strategies';
import { staticTokenSource } from './token-source';
import { StrategyName } from './constants';

function runnerOf({ isCompact = false, blindTerms = [] }: { isCompact?: boolean; blindTerms?: string[] }) {
  const fake = createFakeMcp({ sources: SOURCES, isCompact, blindTerms });
  const gateway = createGateway({
    origin: FAKE_ORIGIN,
    tokenSource: staticTokenSource({ token: 'stale' }),
    fetcher: fake.fetcher,
    readAnswer: fakeAnswerReader,
  });
  return { fake, runner: createSearchRunner({ gateway }) };
}

describe('search evaluation', () => {
  it('scores every strategy, per category and per restriction, over the questions that have gold', async () => {
    const { runner } = runnerOf({});
    const report = await runSearchEval({ questions: QUESTIONS, gold: GOLD, runner, strategies: BUILT_IN_STRATEGIES });
    expect(report.evaluated).toBe(2);
    expect(report.withoutGold).toBe(1);
    const allTokens = report.strategies.find((strategy) => strategy.name === StrategyName.AllTokens);
    const anyToken = report.strategies.find((strategy) => strategy.name === StrategyName.AnyToken);
    expect(allTokens?.overall.recalls.map(({ recall }) => recall)).toEqual([0, 0, 0, 0]);
    expect(anyToken?.overall.recalls.map(({ recall }) => recall)).toEqual([1, 1, 1, 1]);
    expect(anyToken?.byCategory.fact_lookup?.questions).toBe(1);
    expect(anyToken?.byRestriction.restricted.questions).toBe(1);
    expect(anyToken?.byRestriction.unrestricted.questions).toBe(1);
    expect(anyToken?.questions.map(({ id, goldRank }) => [id, goldRank])).toEqual([
      ['Q1', 1],
      ['Q2', 1],
    ]);
  });

  it('counts a question as not applicable when the strategy has no query for it', async () => {
    const { runner } = runnerOf({});
    const report = await runSearchEval({ questions: QUESTIONS, gold: GOLD, runner, strategies: BUILT_IN_STRATEGIES });
    const properNouns = report.strategies.find((strategy) => strategy.name === StrategyName.ProperNouns);
    expect(properNouns?.applicable).toBe(2);
    const noNouns = await runSearchEval({ questions: QUESTIONS, gold: GOLD, runner, strategies: [{ name: 'none', queriesOf: () => [] }] });
    expect(noNouns.strategies[0]?.applicable).toBe(0);
    expect(noNouns.strategies[0]?.overall.meanReciprocalRank).toBe(0);
  });

  it('reads compact answers the same way', async () => {
    const { runner } = runnerOf({ isCompact: true });
    const report = await runSearchEval({ questions: QUESTIONS, gold: GOLD, runner, strategies: BUILT_IN_STRATEGIES });
    const anyToken = report.strategies.find((strategy) => strategy.name === StrategyName.AnyToken);
    expect(anyToken?.overall.meanReciprocalRank).toBe(1);
  });

  it('separates terms the index lost from terms the gold text never had', async () => {
    const { runner } = runnerOf({ blindTerms: ['hotel'] });
    const report = await runSearchEval({ questions: QUESTIONS, gold: GOLD, runner, strategies: [] });
    const { index } = report;
    expect(index.questions).toBe(2);
    expect(index.inTextMissed).toBe(1);
    expect(index.questionsWithMissedTerms).toBe(1);
    expect(index.inTextMatched).toBeGreaterThan(0);
    expect(index.absentFromText).toBeGreaterThan(0);
    expect(index.absentInflected).toBe(1);
    expect(index.inTextMatched + index.inTextMissed + index.inTextCapped + index.absentFromText).toBe(index.termSourcePairs);
  });

  it('searches each term and reads each gold source only once', async () => {
    const { fake, runner } = runnerOf({});
    await runSearchEval({ questions: QUESTIONS, gold: GOLD, runner, strategies: BUILT_IN_STRATEGIES });
    const searches = fake.calls
      .filter((call) => call.tool === Tool.Search)
      .map((call) => JSON.stringify([call.args.question, call.args.terms]));
    expect(new Set(searches).size).toBe(searches.length);
    const readPages = fake.calls.filter((call) => call.tool === Tool.ReadSource && call.args.offset === 0);
    expect(readPages).toHaveLength(2);
  });

  it('writes a Portuguese summary with counts only', async () => {
    const { runner } = runnerOf({});
    const report = await runSearchEval({ questions: QUESTIONS, gold: GOLD, runner, strategies: BUILT_IN_STRATEGIES });
    const markdown = markdownOf({ report });
    expect(markdown).toContain('Perguntas avaliadas: 2');
    expect(markdown).toContain('recall@20');
    expect(markdown).toContain('falha de índice');
    expect(markdown).not.toContain('mortgage');
  });
});
