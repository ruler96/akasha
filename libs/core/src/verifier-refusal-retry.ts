import { VERIFIER_CHARACTER_LIMIT, VERIFIER_REFUSED_RETRY_CHARACTER_FLOOR } from './constants';
import type { PaidCallBudget } from './verifier-port';

function refusedRetryCharacterLimit(): number {
  return Math.max(VERIFIER_CHARACTER_LIMIT / 2, VERIFIER_REFUSED_RETRY_CHARACTER_FLOOR);
}

export async function withRefusalRetry<Outcome, Refusal extends Outcome>({
  attempt,
  isRefusal,
  budget,
  onRetry,
}: {
  attempt: ({ characterLimit }: { characterLimit: number }) => Promise<Outcome>;
  isRefusal: (outcome: Outcome) => outcome is Refusal;
  budget: PaidCallBudget;
  onRetry: ({ refusal }: { refusal: Refusal }) => void;
}): Promise<Outcome> {
  const outcome = await attempt({ characterLimit: VERIFIER_CHARACTER_LIMIT });
  if (!isRefusal(outcome) || !budget.hasCallsLeft()) return outcome;
  onRetry({ refusal: outcome });
  budget.spendCall();
  return attempt({ characterLimit: refusedRetryCharacterLimit() });
}
