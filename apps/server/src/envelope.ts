import type { Tool } from '@akasha/core';
import { TEXT_RESPONSE_TYPE, UNTRUSTED_NOTICE, UNTRUSTED_TAG, UNTRUSTED_TAG_PATTERN } from './constants';

const TAG_REPLACEMENT = '&lt;$1';

export type ToolResult = { content: { type: typeof TEXT_RESPONSE_TYPE; text: string }[]; isError?: boolean };

export function wrapUntrusted({ text, tool }: { text: string; tool: Tool }): string {
  const neutralizedText = text.replace(UNTRUSTED_TAG_PATTERN, TAG_REPLACEMENT);
  return `<${UNTRUSTED_TAG} tool="${tool}">\n${neutralizedText}\n</${UNTRUSTED_TAG}>`;
}

function sourceResultOf({ tool, json }: { tool: Tool; json: string }): ToolResult {
  const text = [UNTRUSTED_NOTICE, wrapUntrusted({ text: json, tool })].join('\n');
  return { content: [{ type: TEXT_RESPONSE_TYPE, text }] };
}

export function resultWithSource({ tool, content }: { tool: Tool; content: unknown }): ToolResult {
  return sourceResultOf({ tool, json: JSON.stringify(content, null, 2) });
}

export function compactResultWithSource({ tool, content }: { tool: Tool; content: unknown }): ToolResult {
  return sourceResultOf({ tool, json: JSON.stringify(content) });
}

export function simpleResult({ content }: { content: unknown }): ToolResult {
  return { content: [{ type: TEXT_RESPONSE_TYPE, text: JSON.stringify(content, null, 2) }] };
}

export function errorResult({ message }: { message: string }): ToolResult {
  return { content: [{ type: TEXT_RESPONSE_TYPE, text: message }], isError: true };
}
