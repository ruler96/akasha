import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AgentRole } from '@akasha/core';
import { z } from 'zod';
import { RESOURCE_ROUTE, TOKEN_ROUTE } from '../src/constants';
import type { Fetcher } from '@akasha/client';
import type { FileRunner } from './script-ports';

const SERVER_DIRECTORY = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TSX_BINARY = join('node_modules', '.bin', 'tsx');
const TOKEN_SCRIPT = join('scripts', 'token-local.ts');
const tokenSchema = z.object({ access_token: z.string().min(1), refresh_token: z.string().min(1), clientId: z.string().min(1) });
const refreshedTokenSchema = z.object({ access_token: z.string().min(1), refresh_token: z.string().min(1) });
const FORM_HEADERS = { 'content-type': 'application/x-www-form-urlencoded' };
const REFRESH_GRANT_TYPE = 'refresh_token';

export type OwnerTokens = { accessToken: string; refreshToken: string; clientId: string };

export async function issueOwnerTokens({
  fileRunner,
  origin,
  persistDirectory,
}: {
  fileRunner: FileRunner;
  origin: string;
  persistDirectory: string;
}): Promise<OwnerTokens> {
  const { stdout } = await fileRunner
    .run({
      command: join(SERVER_DIRECTORY, TSX_BINARY),
      args: [TOKEN_SCRIPT, AgentRole.Owner, '--origin', origin, '--persist-to', persistDirectory],
      directory: SERVER_DIRECTORY,
    })
    .catch(() => {
      throw new Error('Owner token could not be issued');
    });
  const issued = tokenSchema.parse(JSON.parse(stdout));
  return { accessToken: issued.access_token, refreshToken: issued.refresh_token, clientId: issued.clientId };
}

export async function refreshOwnerTokensInto({
  httpFetch,
  origin,
  tokens,
}: {
  httpFetch: Fetcher;
  origin: string;
  tokens: OwnerTokens;
}): Promise<void> {
  const response = await httpFetch(`${origin}${TOKEN_ROUTE}`, {
    method: 'POST',
    headers: FORM_HEADERS,
    body: new URLSearchParams({
      grant_type: REFRESH_GRANT_TYPE,
      refresh_token: tokens.refreshToken,
      client_id: tokens.clientId,
      resource: `${origin}${RESOURCE_ROUTE}`,
    }).toString(),
  });
  if (!response.ok) throw new Error(`Token refresh refused with HTTP ${response.status}: ${await response.text()}`);
  const refreshed = refreshedTokenSchema.parse(await response.json());
  tokens.accessToken = refreshed.access_token;
  tokens.refreshToken = refreshed.refresh_token;
}
