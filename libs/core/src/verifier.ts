import { CHARACTERS_PER_TOKEN, VERIFIER_CHARACTER_LIMIT, VERIFIER_UNAVAILABLE_MESSAGE } from './constants';
import type { Domain, Sensitivity } from './contract';
import { Divergence } from './graph-enums';
import { buildJevBody, decideByJev, type JevBody, type JevDecision } from './jev';
import type { JevLanguage } from './jev-enums';
import { SENSITIVITY_ORDER } from './policy';
import { estimateJevCostUsd, jevCostUsd, runJev, TypeSafeStatusError } from './typesafe';

function verifierBodyOf({ text, language }: { text: string; language: JevLanguage }): JevBody {
  return buildJevBody({ text: text.slice(0, VERIFIER_CHARACTER_LIMIT), language });
}

export async function verifyWithJev({
  text,
  key,
  language,
  fetcher,
}: {
  text: string;
  key: string | null;
  language: JevLanguage;
  fetcher?: typeof fetch;
}): Promise<JevDecision | null> {
  if (key === null) return null;
  try {
    const body = verifierBodyOf({ text, language });
    const { answers } = await runJev({ body, key, fetcher });
    return decideByJev({ answers });
  } catch (error) {
    if (error instanceof TypeSafeStatusError) {
      console.error(VERIFIER_UNAVAILABLE_MESSAGE, error.status);
      return null;
    }
    console.error(VERIFIER_UNAVAILABLE_MESSAGE);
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

export function verificationCostUsd({ textLengths }: { textLengths: number[] }): number {
  const inputTokens = textLengths
    .map((length) => Math.ceil(Math.min(length, VERIFIER_CHARACTER_LIMIT) / CHARACTERS_PER_TOKEN))
    .reduce((sum, tokens) => sum + tokens, 0);
  return jevCostUsd({ inputTokens });
}

export function verificationRequestCostUsd({ texts, language }: { texts: string[]; language: JevLanguage }): number {
  return texts.map((text) => estimateJevCostUsd({ body: verifierBodyOf({ text, language }) })).reduce((sum, cost) => sum + cost, 0);
}
