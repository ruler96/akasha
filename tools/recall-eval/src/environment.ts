import { EnvironmentVariable } from '@akasha/client';
import type { Fetcher } from '@akasha/client';
import { createGateway, type Gateway } from './gateway';
import { fileTokenSource, staticTokenSource } from './token-source';

function requiredVariable({ environment, variable }: { environment: NodeJS.ProcessEnv; variable: EnvironmentVariable }): string {
  const value = environment[variable];
  if (value === undefined || value.length === 0) throw new Error(`${variable} is not set`);
  return value;
}

export function openGateway({
  environment,
  sessionPath,
  fetcher,
  clock,
}: {
  environment: NodeJS.ProcessEnv;
  sessionPath: string | null;
  fetcher: Fetcher;
  clock: () => number;
}): Gateway {
  const origin = new URL(requiredVariable({ environment, variable: EnvironmentVariable.Url })).origin;
  const tokenSource =
    sessionPath === null
      ? staticTokenSource({ token: requiredVariable({ environment, variable: EnvironmentVariable.Token }) })
      : fileTokenSource({ path: sessionPath, origin, fetcher, clock });
  return createGateway({ origin, tokenSource, fetcher });
}
