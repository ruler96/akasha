import { EnvironmentVariable } from './constants';

export type Session = { serverUrl: string; token: string };

function requiredVariable({ environment, variable }: { environment: NodeJS.ProcessEnv; variable: EnvironmentVariable }): string {
  const value = environment[variable];
  if (value === undefined || value.length === 0) throw new Error(`${variable} is not set`);
  return value;
}

export function sessionFromEnvironment({ environment }: { environment: NodeJS.ProcessEnv }): Session {
  return {
    serverUrl: requiredVariable({ environment, variable: EnvironmentVariable.Url }),
    token: requiredVariable({ environment, variable: EnvironmentVariable.Token }),
  };
}
