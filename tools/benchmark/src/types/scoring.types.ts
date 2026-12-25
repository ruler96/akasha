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
