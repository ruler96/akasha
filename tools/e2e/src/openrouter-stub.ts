import { createServer, type IncomingMessage, type Server } from 'node:http';
import { ChunkKind } from '@akasha/core';

const LOOPBACK_HOST = '127.0.0.1';
const BASE_PATH = '/api/v1';
const STATUS_OK = 200;
const STATUS_RATE_LIMITED = 429;
const FAKE_COST_USD = 0.002;

enum OpenRouterSchemaName {
  Edges = 'edges',
  Chunk = 'chunk',
  ChunkKind = 'chunk_kind',
}

type OpenRouterStubRequest = { authorization: string | undefined; body: string; schemaName: OpenRouterSchemaName };
type OpenRouterStubAnswer = { edges: unknown[]; kind: ChunkKind };

export type OpenRouterStub = {
  baseUrl: string;
  requests: OpenRouterStubRequest[];
  answer: (answer: OpenRouterStubAnswer) => void;
  refuseNextChunks: ({ count }: { count: number }) => void;
  stop: () => Promise<void>;
};

async function bodyOf({ request }: { request: IncomingMessage }): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}

function listen({ server }: { server: Server }): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, LOOPBACK_HOST, () => {
      const address = server.address();
      resolve(typeof address === 'object' && address !== null ? address.port : 0);
    });
  });
}

function schemaNameOf({ body }: { body: string }): OpenRouterSchemaName {
  const parsed = JSON.parse(body) as { response_format: { json_schema: { name: string } } };
  return parsed.response_format.json_schema.name as OpenRouterSchemaName;
}

function contentOf({ schemaName, answer }: { schemaName: OpenRouterSchemaName; answer: OpenRouterStubAnswer }): unknown {
  if (schemaName === OpenRouterSchemaName.ChunkKind) return { kind: answer.kind };
  if (schemaName === OpenRouterSchemaName.Chunk) return { kind: answer.kind, edges: answer.edges };
  return { edges: answer.edges };
}

export async function startOpenRouterStub({ edges, kind }: OpenRouterStubAnswer): Promise<OpenRouterStub> {
  const requests: OpenRouterStubRequest[] = [];
  let answer: OpenRouterStubAnswer = { edges, kind };
  let refusalsLeft = 0;
  const server = createServer(async (request, response) => {
    const body = await bodyOf({ request });
    const schemaName = schemaNameOf({ body });
    requests.push({ authorization: request.headers.authorization, body, schemaName });
    if (schemaName === OpenRouterSchemaName.Chunk && refusalsLeft > 0) {
      refusalsLeft -= 1;
      response.writeHead(STATUS_RATE_LIMITED, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: { message: 'refused by the e2e stub' } }));
      return;
    }
    const content = JSON.stringify(contentOf({ schemaName, answer }));
    response.writeHead(STATUS_OK, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ choices: [{ message: { content } }], usage: { cost: FAKE_COST_USD } }));
  });
  const port = await listen({ server });
  return {
    baseUrl: `http://${LOOPBACK_HOST}:${port}${BASE_PATH}`,
    requests,
    answer: (next) => {
      answer = next;
    },
    refuseNextChunks: ({ count }) => {
      refusalsLeft = count;
    },
    stop: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

export { OpenRouterSchemaName };

export function requestsNamedOf({ stub, schemaName }: { stub: OpenRouterStub; schemaName: OpenRouterSchemaName }): OpenRouterStubRequest[] {
  return stub.requests.filter((request) => request.schemaName === schemaName);
}
