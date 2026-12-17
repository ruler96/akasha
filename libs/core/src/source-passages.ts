export type SourcePassage = { offset: number; text: string };

export type PassageSelection = { matchCount: number; passages: SourcePassage[]; passagesLeftOut: number; otherMatchOffsets: number[] };

export function readingTerms({ query }: { query: string | string[] }): string[] {
  throw new Error(`readingTerms is not implemented: ${String(query)}`);
}

export function selectPassages({ text, terms, budgetBytes }: { text: string; terms: string[]; budgetBytes: number }): PassageSelection {
  throw new Error(`selectPassages is not implemented: ${text}${terms.join()}${budgetBytes}`);
}
