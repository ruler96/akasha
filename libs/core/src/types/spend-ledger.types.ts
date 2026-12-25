import type { Clock } from '../clock';
import type { OwnerTimeZone } from '../owner-time-zone';
import type { SpendLedger, SpendProvider } from '../spend-ledger';

export type SpendCap = { ledger: SpendLedger; provider: SpendProvider; capUsd: number; clock: Clock; ownerTimeZone: OwnerTimeZone };
