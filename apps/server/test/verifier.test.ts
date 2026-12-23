import { env } from 'cloudflare:test';
import {
  AgentRole,
  decisionOf,
  Divergence,
  Domain,
  systemClock,
  VerificationLanguage,
  Sensitivity,
  Tool,
  verifierDivergences,
} from '@akasha/core';
import { TYPESAFE_SYSTEM_ONE_URL } from '@akasha/processors';
import { typeSafeTransportOf } from '@akasha/jev-client';
import { describe, expect, it } from 'vitest';
import { BASIC_INTAKE, callTool, obtainToken, toolContent } from './client';
import { queryBrain } from './brain';
import { primaryOwner } from './owners';
import { systemPause } from '../src/adapters/pause-adapter';
import { typeSafeJevVerifier } from '../src/adapters/typesafe-jev-verifier-adapter';
import { verifierKeyOf } from '../src/verifier-key';
import { VERIFIER_CONFIRMED_DOMAIN, VERIFIER_SENSITIVITY } from './typesafe-fake';

type Registration = { sourceId: string; divergences: string[] };

describe('Jev verifier through the worker', () => {
  it('reads the Jev decision through the outbound fetch', async () => {
    const verdict = await typeSafeJevVerifier({
      recordPaidCall: async () => undefined,
      key: verifierKeyOf({ value: env.TYPESAFE_API_KEY }),
      transportOf: () => typeSafeTransportOf({ clock: systemClock, fetcher: fetch, url: TYPESAFE_SYSTEM_ONE_URL }),
      pause: systemPause,
    }).verify({
      text: 'Ask for the painting quote.',
      language: VerificationLanguage.Portuguese,
    });
    const decision = decisionOf({ verdict });
    expect(decision).toEqual({
      domains: [VERIFIER_CONFIRMED_DOMAIN],
      sensitivity: VERIFIER_SENSITIVITY,
      injection: false,
      commitment: false,
    });
  });

  it('records only the divergences when the Jev disagrees', async () => {
    const token = await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
    const agrees = toolContent(
      await callTool({
        token: token.access_token,
        name: Tool.Remember,
        args: {
          ...BASIC_INTAKE,
          text: 'Ask for the painting quote.',
          domain: VERIFIER_CONFIRMED_DOMAIN,
          sensitivity: Sensitivity.Personal,
        },
      }),
    ) as Registration;
    expect(agrees.divergences).toEqual([]);
    const disagrees = toolContent(
      await callTool({
        token: token.access_token,
        name: Tool.Remember,
        args: { ...BASIC_INTAKE, text: 'Meeting with the client on Friday.', domain: Domain.Work, sensitivity: Sensitivity.Personal },
      }),
    ) as Registration;
    expect(disagrees.divergences).toEqual([Divergence.DomainMismatch]);
    const rows = await queryBrain({
      owner: primaryOwner(),
      sql: 'SELECT divergences FROM sources WHERE id = ?',
      params: [disagrees.sourceId],
    });
    expect(rows).toEqual([{ divergences: JSON.stringify([Divergence.DomainMismatch]) }]);
  });

  it('flags an unavailable verifier as a divergence', () => {
    expect(verifierDivergences({ decision: null, domain: Domain.Home, sensitivity: Sensitivity.Personal })).toEqual([
      Divergence.VerifierUnavailable,
    ]);
  });
});
