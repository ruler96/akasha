import { describe, expect, it } from 'vitest';
import { EXTERNAL_PROCESSOR_DISCLOSURES, ExternalProcessor } from '../src/external-processors';
import { VERIFIER_CHARACTER_LIMIT } from '@akasha/core';

describe('external processor disclosures', () => {
  it('names the host the Jev verifier calls', () => {
    expect(EXTERNAL_PROCESSOR_DISCLOSURES[ExternalProcessor.TypeSafe].where).toBe('api.typesafe.ai');
  });

  it('states the verifier character limit from the shared constant', () => {
    expect(EXTERNAL_PROCESSOR_DISCLOSURES[ExternalProcessor.TypeSafe].receives).toContain(
      `the first ${VERIFIER_CHARACTER_LIMIT} characters`,
    );
  });

  it('discloses every processor the enum declares', () => {
    expect(Object.keys(EXTERNAL_PROCESSOR_DISCLOSURES).sort()).toEqual(Object.values(ExternalProcessor).sort());
  });
});
