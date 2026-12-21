export type Pause = (wait: { milliseconds: number; signal: AbortSignal }) => Promise<void>;
