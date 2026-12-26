import { AgentRole, Domain, Sensitivity, Tool, VerificationVerdictStatus, type Verifier } from '@akasha/core';
import { afterEach, describe, expect, it } from 'vitest';
import { BASIC_INTAKE, callTool, obtainToken, toolError } from './client';
import { primaryOwner } from './owners';
import { armVerifier } from './adapters/worker-entry';

const REMEMBERED_TEXT = 'Remember the verifier the test wiring armed.';

describe('brain dependencies', () => {
  afterEach(() => {
    armVerifier({ verifier: null });
  });

  it('verifies a remembered source through the verifier the test wiring armed', async () => {
    const verifiedTexts: string[] = [];
    const armedVerifier: Verifier = {
      verify: async ({ text }) => {
        verifiedTexts.push(text);
        return {
          status: VerificationVerdictStatus.Decided,
          decision: { domains: [Domain.Work], sensitivity: Sensitivity.Personal, injection: false, commitment: false },
        };
      },
      estimateCostUsd: () => 0,
      costOfUsage: () => 0,
    };
    armVerifier({ verifier: armedVerifier });
    const token = await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
    const response = await callTool({
      token: token.access_token,
      name: Tool.Remember,
      args: { ...BASIC_INTAKE, text: REMEMBERED_TEXT, domain: Domain.Work, sensitivity: Sensitivity.Personal },
    });
    expect(toolError(response)).toBeNull();
    expect(verifiedTexts).toEqual([REMEMBERED_TEXT]);
  });
});
