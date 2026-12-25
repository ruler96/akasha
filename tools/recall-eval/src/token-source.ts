import { z } from 'zod';
import { MILLISECONDS_PER_SECOND, REFRESH_MARGIN_MILLISECONDS } from '@akasha/client';
import { oauthClientOf } from '@akasha/client';
import { AuthenticationExpiredError, type Fetcher } from '@akasha/client';
import type { FileSystem } from '@akasha/core';
import { readJsonFile, prettyJsonOf, writePrivateFile } from './json-files';

export type TokenSource = { token: () => Promise<string>; renew: () => Promise<string> };

const sessionFileSchema = z.looseObject({ access_token: z.string(), refresh_token: z.string(), clientId: z.string() });

export function staticTokenSource({ token }: { token: string }): TokenSource {
  return {
    token: async () => token,
    renew: async () => {
      throw new AuthenticationExpiredError();
    },
  };
}

export function fileTokenSource({
  fileSystem,
  path,
  origin,
  fetcher,
  clock,
}: {
  fileSystem: FileSystem;
  path: string;
  origin: string;
  fetcher: Fetcher;
  clock: () => number;
}): TokenSource {
  let accessToken: string | null = null;
  let expiresAt = 0;
  let renewing: Promise<string> | null = null;

  async function rotate(): Promise<string> {
    const stored = await readJsonFile({ fileSystem, path, schema: sessionFileSchema });
    const issued = await oauthClientOf().refreshTokens({ origin, clientId: stored.clientId, refreshToken: stored.refresh_token, fetcher });
    await writePrivateFile({
      fileSystem,
      path,
      content: prettyJsonOf({ value: { ...stored, access_token: issued.accessToken, refresh_token: issued.refreshToken } }),
    });
    accessToken = issued.accessToken;
    expiresAt = clock() + issued.expiresInSeconds * MILLISECONDS_PER_SECOND - REFRESH_MARGIN_MILLISECONDS;
    return issued.accessToken;
  }

  function renew(): Promise<string> {
    if (renewing !== null) return renewing;
    renewing = rotate().finally(() => {
      renewing = null;
    });
    return renewing;
  }

  async function token(): Promise<string> {
    if (accessToken !== null && clock() < expiresAt) return accessToken;
    return renew();
  }

  return { token, renew };
}
