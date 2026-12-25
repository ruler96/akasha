export type SpawnEnd = { status: number | null; signal: NodeJS.Signals | null; errorText: string | null };

export type SpawnResult = { status: number | null; signal: NodeJS.Signals | null; error?: Error };
