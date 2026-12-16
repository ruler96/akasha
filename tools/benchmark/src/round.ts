import { REPORT_DECIMALS } from './constants';

export function round({ value, decimals = REPORT_DECIMALS }: { value: number; decimals?: number }): number {
  return Number(value.toFixed(decimals));
}
