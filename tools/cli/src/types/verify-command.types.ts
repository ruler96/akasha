export type VerifyArguments = { boxSlug: string; dryRun: boolean; includeUnrecorded: boolean };

export type VerifyReport = { pages: number; sources: number; verified: number; unavailable: number; estimatedUsd: number };
