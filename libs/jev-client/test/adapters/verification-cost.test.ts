import { describe, expect, it } from 'vitest';
import { estimateVerifyUsd, verificationCostUsd } from '../../src/adapters/verification-cost';

describe('estimateVerifyUsd', () => {
  it('prices only the items marked for verification', () => {
    const items = [
      { verify: true, textLength: 400 },
      { verify: false, textLength: 9000 },
      { verify: true, textLength: 1200 },
    ];
    expect(estimateVerifyUsd({ items })).toBe(verificationCostUsd({ textLengths: [400, 1200] }));
  });

  it('costs the same as an empty batch when nothing is verified', () => {
    expect(estimateVerifyUsd({ items: [{ verify: false, textLength: 500 }] })).toBe(verificationCostUsd({ textLengths: [] }));
  });
});
