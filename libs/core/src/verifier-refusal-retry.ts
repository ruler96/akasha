import { VERIFIER_CHARACTER_LIMIT, VERIFIER_REFUSED_RETRY_CHARACTER_FLOOR } from './constants';
import type { PaidCallBudget } from './verifier-port';

function refusedRetryCharacterLimit(): number {
  return Math.max(VERIFIER_CHARACTER_LIMIT / 2, VERIFIER_REFUSED_RETRY_CHARACTER_FLOOR);
}

export async function withRefusalRetry<Result, Refusal extends Error>({
  attempt,
  isRefusal,
  budget,
  onRefusal,
}: {
  attempt: ({ characterLimit }: { characterLimit: number }) => Promise<Result>;
  isRefusal: (error: unknown) => error is Refusal;
  budget: PaidCallBudget;
  onRefusal: ({ error }: { error: Refusal }) => void;
}): Promise<Result> {
  try {
    return await attempt({ characterLimit: VERIFIER_CHARACTER_LIMIT });
  } catch (error) {
    if (!isRefusal(error) || !budget.hasCallsLeft()) throw error;
    onRefusal({ error });
    budget.spendCall();
  }
  return attempt({ characterLimit: refusedRetryCharacterLimit() });
}
