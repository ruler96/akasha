export type MoveArguments = { toBox: string; sourceIds: string[]; externalReferences: string[] };

export type MoveFailure = { requested: string; reason: string | null };

export type MoveReport = { moved: number; unchanged: number; failures: MoveFailure[] };
