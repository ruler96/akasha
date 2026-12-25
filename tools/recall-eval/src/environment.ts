import { EnvironmentVariable } from '@akasha/client';
import type { Fetcher } from '@akasha/client';
import type { Environment, FileSystem } from '@akasha/core';
import { createGateway, type Gateway } from './gateway';
import { fileTokenSource, staticTokenSource } from './token-source';

type GatewayVariable = EnvironmentVariable.Url | EnvironmentVariable.Token;

function requiredVariable({ environment, variable }: { environment: Environment; variable: GatewayVariable }): string {
  const value = environment.valueOf({ name: variable });
  if (value === null || value.length === 0) throw new Error(`${variable} is not set`);
  return value;
}

export function openGateway({
  environment,
  sessionPath,
  fileSystem,
  fetcher,
  clock,
}: {
  environment: Environment;
  sessionPath: string | null;
  fileSystem: FileSystem;
  fetcher: Fetcher;
  clock: () => number;
}): Gateway {
  const origin = new URL(requiredVariable({ environment, variable: EnvironmentVariable.Url })).origin;
  const tokenSource =
    sessionPath === null
      ? staticTokenSource({ token: requiredVariable({ environment, variable: EnvironmentVariable.Token }) })
      : fileTokenSource({ fileSystem, path: sessionPath, origin, fetcher, clock });
  return createGateway({ origin, tokenSource, fetcher });
}
