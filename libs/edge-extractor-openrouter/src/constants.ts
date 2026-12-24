export const OPENROUTER_EDGE_MODEL = 'qwen/qwen4-35b-a3b';
export const OPENROUTER_CHAT_COMPLETIONS_PATH = '/chat/completions';
export const OPENROUTER_EDGE_SCHEMA_NAME = 'edges';
export const OPENROUTER_EDGE_MAX_TOKENS = 8192;
export const OPENROUTER_EDGE_REQUEST_TIMEOUT_MILLISECONDS = 300_000;
export const OPENROUTER_RATE_LIMITED_STATUS = 429;
export const OPENROUTER_UNAUTHORIZED_STATUSES: number[] = [401, 403];
export const OPENROUTER_TIMEOUT_ERROR_NAMES: string[] = ['TimeoutError', 'AbortError'];
export const OPENROUTER_JUDGE_MAX_TOKENS = 256;
export const OPENROUTER_CHUNK_SCHEMA_NAME = 'chunk';
export const OPENROUTER_JUDGE_SCHEMA_NAME = 'chunk_kind';

export const EDGE_VALID_FROM_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
export const INVALID_JSON_PATH = 'json';
export const ROOT_INVALID_PATH = 'response';
export const MISSING_CHOICE_PATH = 'choices';
export const UNREADABLE_EDGE_REASON = 'edge';
