export type TimedRequestInit = RequestInit & { timeoutMilliseconds?: number };

export type Fetcher = (input: Parameters<typeof fetch>[0], init?: TimedRequestInit) => Promise<Response>;
