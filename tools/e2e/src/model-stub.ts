import { createServer, type IncomingMessage, type Server } from 'node:http';
import { ChunkKind, HTTP_OK_STATUS_CODE, HTTP_TOO_MANY_REQUESTS_STATUS_CODE } from '@akasha/core';

const LOOPBACK_HOST = '127.0.0.1';
const BASE_PATH = '/api/v1';
const FAKE_COST_USD = 0.002;

enum StubFinishReason {
  Stop = 'stop',
}

enum ModelSchemaName {
  Edges = 'edges',
  Chunk = 'chunk',
  ChunkKind = 'chunk_kind',
}

type ModelStubRequest = { authorization: string | undefined; body: string; schemaName: ModelSchemaName };
type ModelStubAnswer = { edges: unknown[]; kind: ChunkKind };
type ModelStubChunkAnswer = ModelStubAnswer | null;

export type ModelStub = {
  baseUrl: string;
  requests: ModelStubRequest[];
  answer: (answer: ModelStubAnswer) => void;
  refuseNextChunks: ({ count }: { count: number }) => void;
  respondTo: ({ marker, answer }: { marker: string; answer: ModelStubChunkAnswer }) => void;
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

function schemaNameOf({ body }: { body: string }): ModelSchemaName {
  const parsed = JSON.parse(body) as { response_format: { json_schema: { name: string } } };
  return parsed.response_format.json_schema.name as ModelSchemaName;
}

function contentOf({ schemaName, answer }: { schemaName: ModelSchemaName; answer: ModelStubAnswer }): unknown {
  if (schemaName === ModelSchemaName.ChunkKind) return { kind: answer.kind };
  if (schemaName === ModelSchemaName.Chunk) return { kind: answer.kind, edges: answer.edges };
  return { edges: answer.edges };
}

function chunkAnswerOf({
  body,
  rules,
  fallback,
}: {
  body: string;
  rules: Map<string, ModelStubChunkAnswer>;
  fallback: ModelStubAnswer;
}): ModelStubChunkAnswer {
  const matched = [...rules].find(([marker]) => body.includes(marker));
  return matched === undefined ? fallback : matched[1];
}

export async function startModelStub({ edges, kind }: ModelStubAnswer): Promise<ModelStub> {
  const requests: ModelStubRequest[] = [];
  let answer: ModelStubAnswer = { edges, kind };
  let refusalsLeft = 0;
  const chunkRules = new Map<string, ModelStubChunkAnswer>();
  const server = createServer(async (request, response) => {
    const body = await bodyOf({ request });
    const schemaName = schemaNameOf({ body });
    requests.push({ authorization: request.headers.authorization, body, schemaName });
    if (schemaName === ModelSchemaName.Chunk && refusalsLeft > 0) {
      refusalsLeft -= 1;
      response.writeHead(HTTP_TOO_MANY_REQUESTS_STATUS_CODE, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: { message: 'refused by the e2e stub' } }));
      return;
    }
    const chosen = schemaName === ModelSchemaName.Chunk ? chunkAnswerOf({ body, rules: chunkRules, fallback: answer }) : answer;
    const content = chosen === null ? 'not an edge response' : JSON.stringify(contentOf({ schemaName, answer: chosen }));
    response.writeHead(HTTP_OK_STATUS_CODE, { 'content-type': 'application/json' });
    response.end(
      JSON.stringify({ choices: [{ message: { content }, finish_reason: StubFinishReason.Stop }], usage: { cost: FAKE_COST_USD } }),
    );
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
    respondTo: ({ marker, answer: next }) => {
      chunkRules.set(marker, next);
    },
    stop: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

export { ModelSchemaName };

export function requestsNamedOf({ stub, schemaName }: { stub: ModelStub; schemaName: ModelSchemaName }): ModelStubRequest[] {
  return stub.requests.filter((request) => request.schemaName === schemaName);
}
