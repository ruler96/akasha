export type EdgeCompletionAnswer = { content: string; costUsd: number };

export type EdgeCompletionParseResult<T> = { value: T } | { invalidPath: string };
