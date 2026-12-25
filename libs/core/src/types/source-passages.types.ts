
export type SourcePassage = { offset: number; text: string };

export type PassageSelection = { matchCount: number; passages: SourcePassage[]; passagesLeftOut: number; otherMatchOffsets: number[] };
