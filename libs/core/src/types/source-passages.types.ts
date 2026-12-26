export type SourcePassage = { offset: number; text: string };

export type PassageSelection = { matchCount: number; passages: SourcePassage[]; passagesLeftOut: number; otherMatchOffsets: number[] };

export type Match = { offset: number; length: number; term: string };

export type Window = { start: number; end: number; terms: Set<string> };
