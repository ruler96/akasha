import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { EXTERNAL_PROCESSOR_DISCLOSURES, ExternalProcessor, REGISTERED_PROCESSOR_NAMES } from '../src/external-processors';

describe('external processor disclosures', () => {
  it('names the host the Jev verifier calls', () => {
    expect(EXTERNAL_PROCESSOR_DISCLOSURES[ExternalProcessor.Verifier].where).toBe('api.typesafe.ai');
  });

  it('states the verifier character limit from the shared constant', () => {
    expect(EXTERNAL_PROCESSOR_DISCLOSURES[ExternalProcessor.Verifier].receives).toContain('the first 90,000 characters');
  });

  it('discloses every processor the enum declares', () => {
    expect(Object.keys(EXTERNAL_PROCESSOR_DISCLOSURES).sort()).toEqual(Object.values(ExternalProcessor).sort());
  });
});

describe('the processor registry as data', () => {
  it('leaves no placeholder in the disclosures', () => {
    Object.values(EXTERNAL_PROCESSOR_DISCLOSURES).forEach(({ receives }) => expect(receives).not.toMatch(/\{\w+\}/));
  });

  it('names no vendor in the code that loads the registry', () => {
    const code = readFileSync(new URL('../src/external-processors.ts', import.meta.url), 'utf8').toLowerCase();
    REGISTERED_PROCESSOR_NAMES.forEach((name) => expect(code).not.toContain(name.toLowerCase()));
  });
});
