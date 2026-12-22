import { createServer, type IncomingMessage, type Server } from 'node:http';

const LOOPBACK_HOST = '127.0.0.1';
const COMPLETIONS_PATH = '/api/v1/chat/completions';
const STATUS_OK = 200;
const FAKE_COST_USD = 0.002;

type OpenRouterStubRequest = { authorization: string | undefined; body: string };

export type OpenRouterStub = {
  url: string;
  requests: OpenRouterStubRequest[];
  answer: ({ edges }: { edges: unknown[] }) => void;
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

export async function startOpenRouterStub({ edges }: { edges: unknown[] }): Promise<OpenRouterStub> {
  const requests: OpenRouterStubRequest[] = [];
  let answeredEdges = edges;
  const server = createServer(async (request, response) => {
    const body = await bodyOf({ request });
    requests.push({ authorization: request.headers.authorization, body });
    const content = JSON.stringify({ edges: answeredEdges });
    response.writeHead(STATUS_OK, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ choices: [{ message: { content } }], usage: { cost: FAKE_COST_USD } }));
  });
  const port = await listen({ server });
  return {
    url: `http://${LOOPBACK_HOST}:${port}${COMPLETIONS_PATH}`,
    requests,
    answer: ({ edges: nextEdges }) => {
      answeredEdges = nextEdges;
    },
    stop: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
