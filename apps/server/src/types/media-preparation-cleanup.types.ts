import { type PreparationCleanupKind } from '../enums';

export type PreparationCleanupOutcome = { kind: PreparationCleanupKind.Cleaned } | { kind: PreparationCleanupKind.Failed; reason: string };
