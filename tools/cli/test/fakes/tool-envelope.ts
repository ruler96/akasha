import { ToolRefusedError } from '@akasha/core';

export type ToolRequest = { name: string; toolArguments: Record<string, unknown> };

export function toolRequestOf({ init }: { init: RequestInit | undefined }): ToolRequest {
  const { params } = JSON.parse(String(init?.body)) as { params: { name: string; arguments: Record<string, unknown> } };
  return { name: params.name, toolArguments: params.arguments };
}

export function toolResponseOf({ text, isError }: { text: string; isError: boolean }): Response {
  return Response.json({ jsonrpc: '2.0', id: 1, result: { isError, content: [{ type: 'text', text }] } });
}

export async function answeredResponseOf({
  answerTextOf,
  request,
}: {
  answerTextOf: (request: ToolRequest) => Promise<string>;
  request: ToolRequest;
}): Promise<Response> {
  try {
    return toolResponseOf({ text: await answerTextOf(request), isError: false });
  } catch (error) {
    if (!(error instanceof ToolRefusedError)) throw error;
    return toolResponseOf({ text: error.message, isError: true });
  }
}
