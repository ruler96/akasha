import { EnvironmentVariable } from '@akasha/client';
import type { Fetcher } from '@akasha/client';
import { createGateway, type Gateway } from './gateway';
import { fileTokenSource, staticTokenSource } from './token-source';

type GatewayVariable = EnvironmentVariable.Url | EnvironmentVariable.Token;

export type GatewayEnvironment = Partial<Record<GatewayVariable, string>>;

function requiredVariable({ environment, variable }: { environment: GatewayEnvironment; variable: GatewayVariable }): string {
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
  environment: GatewayEnvironment;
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
