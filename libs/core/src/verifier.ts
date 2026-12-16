import { VERIFIER_CHARACTER_LIMIT } from './constants';
import type { Domain, Sensitivity } from './contract';
import { Divergence } from './graph-enums';
import { buildJevBody, decideByJev, type JevDecision } from './jev';
import type { JevLanguage } from './jev-enums';
import { SENSITIVITY_ORDER } from './policy';
import { runJev } from './typesafe';

export async function verifyWithJev({
  text,
  key,
  language,
  fetcher,
}: {
  text: string;
  key: string;
  language: JevLanguage;
  fetcher?: typeof fetch;
}): Promise<JevDecision | null> {
  try {
    const body = buildJevBody({ text: text.slice(0, VERIFIER_CHARACTER_LIMIT), language });
    const { answers } = await runJev({ body, key, fetcher });
    return decideByJev({ answers });
  } catch (error) {
    console.error('Jev verifier unavailable', error);
    return null;
  }
}

export function verifierDivergences({
  decision,
  domain,
  sensitivity,
}: {
  decision: JevDecision | null;
  domain: Domain;
  sensitivity: Sensitivity;
}): Divergence[] {
  if (decision === null) return [Divergence.VerifierUnavailable];
  const domainDiverges = !decision.domains.includes(domain);
  const higherSensitivity = SENSITIVITY_ORDER.indexOf(decision.sensitivity) > SENSITIVITY_ORDER.indexOf(sensitivity);
  const divergences: [boolean, Divergence][] = [
    [domainDiverges, Divergence.DomainMismatch],
    [higherSensitivity, Divergence.HigherSensitivity],
  ];
  return divergences.filter(([occurred]) => occurred).map(([, divergence]) => divergence);
}
