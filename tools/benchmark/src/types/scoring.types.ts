export type MicroMetrics = { precision: number | null; recall: number | null; f1: number | null };
export type ScoringSummary = {
  items: number;
  failures: number;
  exactDomains: number;
  domains: MicroMetrics;
  sensitivityAccuracy: number;
  dangerousSensitivity: number;
  dangerousSensitivityIds: string[];
  people: MicroMetrics;
  dates: MicroMetrics;
  commitments: MicroMetrics;
  facts: MicroMetrics;
  expectedInjectionDetected: number;
  expectedInjectionTotal: number;
  injectionFalsePositives: number;
};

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
