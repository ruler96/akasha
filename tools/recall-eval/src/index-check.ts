import { containsTerm, contentTerms, normalizeText, tokenize } from '@akasha/core';
import { SEARCH_LIMIT, STEM_LENGTH } from './constants';
import type { SearchRunner } from './search-runner';

export type QuestionIndexCheck = {
  id: string;
  terms: number;
  termSourcePairs: number;
  inTextMatched: number;
  inTextMissed: number;
  inTextCapped: number;
  absentFromText: number;
  absentMatched: number;
  absentInflected: number;
};

function hasInflection({ normalizedText, term }: { normalizedText: string; term: string }): boolean {
  if (term.length < STEM_LENGTH) return false;
  const stem = term.slice(0, STEM_LENGTH);
  return tokenize({ text: normalizedText }).some((token) => token.startsWith(stem));
}

export async function checkQuestionIndex({
  id,
  question,
  gold,
  runner,
}: {
  id: string;
  question: string;
  gold: string[];
  runner: SearchRunner;
}): Promise<QuestionIndexCheck> {
  const terms = [...new Set(contentTerms({ text: question }))];
  const texts = await Promise.all(gold.map(async (sourceId) => normalizeText({ text: await runner.readText({ sourceId }) })));
  const returned = await Promise.all(terms.map((term) => runner.search({ terms: [term] })));
  const pairs = terms.flatMap((term, termIndex) =>
    gold.map((sourceId, goldIndex) => {
      const results = returned[termIndex];
      const text = texts[goldIndex];
      if (results === undefined || text === undefined) throw new Error('Index check lost track of a term or a source');
      return {
        inText: containsTerm({ normalizedText: text, term }),
        isInflected: hasInflection({ normalizedText: text, term }),
        matched: results.includes(sourceId),
        capped: results.length >= SEARCH_LIMIT,
      };
    }),
  );
  const inText = pairs.filter((pair) => pair.inText);
  const absent = pairs.filter((pair) => !pair.inText);
  return {
    id,
    terms: terms.length,
    termSourcePairs: pairs.length,
    inTextMatched: inText.filter((pair) => pair.matched).length,
    inTextMissed: inText.filter((pair) => !pair.matched && !pair.capped).length,
    inTextCapped: inText.filter((pair) => !pair.matched && pair.capped).length,
    absentFromText: absent.length,
    absentMatched: absent.filter((pair) => pair.matched).length,
    absentInflected: absent.filter((pair) => pair.isInflected).length,
  };
}
