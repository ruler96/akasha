import { describe, expect, it } from 'vitest';
import { StrategyName } from './constants';
import { BUILT_IN_STRATEGIES } from './strategies';

function strategyNamed({ name }: { name: StrategyName }) {
  const strategy = BUILT_IN_STRATEGIES.find((candidate) => candidate.name === name);
  if (strategy === undefined) throw new Error(`No strategy ${name}`);
  return strategy;
}

describe('built-in search strategies', () => {
  it('all tokens sends one query with every distinct content term', () => {
    expect(strategyNamed({ name: StrategyName.AllTokens }).queriesOf({ question: 'Qual o banco do banco de Marta?' })).toEqual([
      ['banco', 'marta'],
    ]);
  });

  it('any token sends one query per content term', () => {
    expect(strategyNamed({ name: StrategyName.AnyToken }).queriesOf({ question: 'Qual o banco de Marta?' })).toEqual([
      ['banco'],
      ['marta'],
    ]);
  });

  it('proper nouns keeps capitalised words that do not open a sentence', () => {
    const strategy = strategyNamed({ name: StrategyName.ProperNouns });
    expect(strategy.queriesOf({ question: 'Qual banco financiou o apartamento de Marta em Lisboa? Depois Paulo vendeu' })).toEqual([
      ['marta', 'lisboa', 'paulo'],
    ]);
  });

  it('answers no query when the question has nothing to search for', () => {
    expect(strategyNamed({ name: StrategyName.ProperNouns }).queriesOf({ question: 'Qual banco financiou?' })).toEqual([]);
    expect(strategyNamed({ name: StrategyName.AllTokens }).queriesOf({ question: 'Qual o de?' })).toEqual([]);
  });
});
