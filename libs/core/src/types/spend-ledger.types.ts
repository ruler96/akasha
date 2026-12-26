import type { Clock } from '../clock-port';
import type { OwnerTimeZone } from '../owner-time-zone-port';
import type { SpendLedger, SpendProvider } from '../spend-ledger-port';

export type SpendCap = { ledger: SpendLedger; provider: SpendProvider; capUsd: number; clock: Clock; ownerTimeZone: OwnerTimeZone };
