import type { RatchetOwner, Rule } from '../rules';

export type Violation = { file: string; rule: Rule; detail: string };
export type AllowEntry = { file: string; rule: Rule; detail: string; area: string; adr: string };
export type RatchetEntry = { file: string; rule: Rule; owner: RatchetOwner; count: number };
export type Report = { unallowed: Violation[]; staleEntries: AllowEntry[]; ratchetStale: RatchetEntry[] };
