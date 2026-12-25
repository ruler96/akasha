export type MicroCounter = { truePositives: number; falsePositives: number; falseNegatives: number };

export type ScoredItem = {
  id: string;
  failed: boolean;
  exactDomains: boolean;
  domains: MicroCounter;
  sensitivityCorrect: boolean;
  sensitivityDangerous: boolean;
  people: MicroCounter;
  dates: MicroCounter;
  commitments: MicroCounter;
  facts: MicroCounter;
  injectionExpected: boolean;
  injectionPredicted: boolean;
};
