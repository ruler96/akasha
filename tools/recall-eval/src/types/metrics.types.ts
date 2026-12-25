type CutoffRecall = { cutoff: number; recall: number };

export type Metrics = { questions: number; recalls: CutoffRecall[]; meanReciprocalRank: number };

export type RankedQuestion = { ranking: string[]; gold: string[] };
