import type { TEXT_RESPONSE_TYPE } from '../constants';

export type ToolResult = { content: { type: typeof TEXT_RESPONSE_TYPE; text: string }[]; isError?: boolean };
