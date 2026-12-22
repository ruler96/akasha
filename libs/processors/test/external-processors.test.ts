import { describe, expect, it } from 'vitest';
import { EXTERNAL_PROCESSOR_DISCLOSURES, ExternalProcessor, REGISTERED_PROCESSOR_HOSTS } from '../src/external-processors';
import { TYPESAFE_SYSTEM_ONE_URL } from '../src/typesafe-url';

describe('processor registry', () => {
  it('registers TypeSafe under the host of its system one URL', () => {
    const host = new URL(TYPESAFE_SYSTEM_ONE_URL).host;
    expect(EXTERNAL_PROCESSOR_DISCLOSURES[ExternalProcessor.TypeSafe].hosts).toEqual([host]);
    expect(REGISTERED_PROCESSOR_HOSTS).toContain(host);
  });
});
