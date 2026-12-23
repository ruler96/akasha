import { verificationCostUsd } from '@akasha/jev-client';
import type { PreparedItem } from '../import-plan';

export function estimateVerifyUsd({ items }: { items: PreparedItem[] }): number {
  return verificationCostUsd({ textLengths: items.filter((item) => item.verify).map((item) => item.textLength) });
}
