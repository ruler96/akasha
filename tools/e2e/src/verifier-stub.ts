import { createServer, type IncomingMessage, type Server } from 'node:http';
import { HTTP_OK_STATUS_CODE } from '@akasha/core';
import { FAKE_VERIFIER_ANSWERS } from './fake-verifier-answers';

const LOOPBACK_HOST = '127.0.0.1';
const VERIFIER_PATH = '/v1/systemone';
const FAKE_INPUT_TOKENS = 100;
const SCRIPTED_RETRY_AFTER_SECONDS = '0';

type VerifierStubRequest = { authorization: string | undefined; body: string };

export type VerifierStub = {
  url: string;
  requests: VerifierStubRequest[];
  script: ({ statuses }: { statuses: number[] }) => void;
  billInputTokens: ({ tokens }: { tokens: number }) => void;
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

export async function startVerifierStub(): Promise<VerifierStub> {
  const requests: VerifierStubRequest[] = [];
  const scripted: number[] = [];
  let billedInputTokens = FAKE_INPUT_TOKENS;
  const server = createServer(async (request, response) => {
    const body = await bodyOf({ request });
    requests.push({ authorization: request.headers.authorization, body });
    const next = scripted.shift();
    if (next !== undefined && next !== HTTP_OK_STATUS_CODE) {
      response.writeHead(next, { 'content-type': 'text/plain', 'retry-after': SCRIPTED_RETRY_AFTER_SECONDS });
      response.end('rate limited');
      return;
    }
    response.writeHead(HTTP_OK_STATUS_CODE, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ answers: FAKE_VERIFIER_ANSWERS, usage: { input_tokens: billedInputTokens, output_tokens: 0 } }));
  });
  const port = await listen({ server });
  return {
    url: `http://${LOOPBACK_HOST}:${port}${VERIFIER_PATH}`,
    requests,
    script: ({ statuses }) => {
      scripted.push(...statuses);
    },
    billInputTokens: ({ tokens }) => {
      billedInputTokens = tokens;
    },
    stop: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
