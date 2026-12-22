export const OPENROUTER_EDGE_MODEL = 'qwen/qwen4-35b-a3b';
export const OPENROUTER_EDGE_URL = 'https://openrouter.ai/api/v1/chat/completions';
export const OPENROUTER_EDGE_SCHEMA_NAME = 'edges';
export const OPENROUTER_EDGE_MAX_TOKENS = 8192;
export const OPENROUTER_EDGE_REQUEST_TIMEOUT_MILLISECONDS = 300_000;
export const OPENROUTER_RATE_LIMITED_STATUS = 429;
export const OPENROUTER_UNAUTHORIZED_STATUSES: number[] = [401, 403];
export const OPENROUTER_TIMEOUT_ERROR_NAMES: string[] = ['TimeoutError', 'AbortError'];
