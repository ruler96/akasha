import type { Fetcher } from '@akasha/client';

export function createFakeNotImportedServer(): Fetcher {
  return async (_input, init) => {
    const { params } = JSON.parse(String(init?.body)) as { params: { arguments: { items: unknown[] } } };
    const payload = { recorded: params.arguments.items.length };
    return Response.json({ jsonrpc: '2.0', id: 1, result: { isError: false, content: [{ type: 'text', text: JSON.stringify(payload) }] } });
  };
}
