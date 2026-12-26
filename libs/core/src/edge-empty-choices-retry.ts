import type { EdgeExtractionFailure, EmptyChoicesReply } from './edge-extractor-port';
import { EdgeExtractionFailureReason } from './edge-extractor-port';

export const EDGE_MISSING_CHOICE_PATH = 'choices';

function isEmptyChoicesReply<Success extends object>(
  result: Success | EdgeExtractionFailure | EmptyChoicesReply,
): result is EmptyChoicesReply {
  return 'emptyChoicesCostUsd' in result;
}

function costOf({ costs }: { costs: (number | null)[] }): number | null {
  const knownCosts = costs.filter((cost): cost is number => cost !== null);
  if (knownCosts.length !== costs.length) return null;
  return knownCosts.reduce((total, cost) => total + cost, 0);
}

export async function retryOnEmptyChoicesOf<Success extends { costUsd: number }>({
  attempt,
}: {
  attempt: () => Promise<Success | EdgeExtractionFailure | EmptyChoicesReply>;
}): Promise<Success | EdgeExtractionFailure> {
  const first = await attempt();
  if (!isEmptyChoicesReply(first)) return first;
  const retried = await attempt();
  if (isEmptyChoicesReply(retried)) {
    return {
      reason: EdgeExtractionFailureReason.InvalidResponse,
      costUsd: first.emptyChoicesCostUsd + retried.emptyChoicesCostUsd,
      invalidPath: EDGE_MISSING_CHOICE_PATH,
    };
  }
  if ('reason' in retried) return { ...retried, costUsd: costOf({ costs: [first.emptyChoicesCostUsd, retried.costUsd] }) };
  return { ...retried, costUsd: first.emptyChoicesCostUsd + retried.costUsd };
}
