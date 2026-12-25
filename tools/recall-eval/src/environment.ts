import { EnvironmentVariable } from '@akasha/client';
import type { Fetcher } from '@akasha/client';
import type { FileSystem } from '@akasha/core';
import { createGateway } from './gateway';
import { fileTokenSource, staticTokenSource } from './token-source';
import type { Gateway } from './types/gateway.types';

type GatewayVariable = EnvironmentVariable.Url | EnvironmentVariable.Token;

type GatewayEnvironment = Partial<Record<GatewayVariable, string>>;

function requiredVariable({ environment, variable }: { environment: GatewayEnvironment; variable: GatewayVariable }): string {
  const value = environment[variable];
  if (value === undefined || value.length === 0) throw new Error(`${variable} is not set`);
  return value;
}

export function openGateway({
  environment,
  sessionPath,
  fileSystem,
  fetcher,
  clock,
}: {
  environment: GatewayEnvironment;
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
