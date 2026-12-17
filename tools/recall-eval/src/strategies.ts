import { contentTerms } from '@akasha/core';
import { StrategyName } from './constants';

export type SearchStrategy = { name: string; queriesOf: (input: { question: string }) => string[][] };

const SENTENCE_END = /[.!?]$/;
const UPPERCASE_START = /^\p{Lu}/u;
const WHITESPACE = /\s+/;

function wholeQuestion({ question }: { question: string }): string[][] {
  const terms = [...new Set(contentTerms({ text: question }))];
  return terms.length === 0 ? [] : [terms];
}

function eachToken({ question }: { question: string }): string[][] {
  return wholeQuestion({ question }).flatMap((terms) => terms.map((term) => [term]));
}

function properNouns({ question }: { question: string }): string[][] {
  const words = question.split(WHITESPACE);
  const nouns = words.filter((word, index) => {
    const previous = words[index - 1];
    const startsSentence = index === 0 || (previous !== undefined && SENTENCE_END.test(previous));
    return !startsSentence && UPPERCASE_START.test(word);
  });
  const terms = [...new Set(nouns.flatMap((noun) => contentTerms({ text: noun })))];
  return terms.length === 0 ? [] : [terms];
}

export const BUILT_IN_STRATEGIES: SearchStrategy[] = [
  { name: StrategyName.AllTokens, queriesOf: wholeQuestion },
  { name: StrategyName.AnyToken, queriesOf: eachToken },
  { name: StrategyName.ProperNouns, queriesOf: properNouns },
];
