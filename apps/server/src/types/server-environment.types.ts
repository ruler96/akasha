import { type ServerConfiguration } from './server-configuration.types';

export type ServerEnvironment<Bindings extends { DIRECTORY: unknown; OAUTH_KV: unknown; BRAIN: unknown }> = {
  configuration: () => ServerConfiguration;
  verifierApiKey: () => string | undefined;
  verifierSystemUrl: () => string;
  verifierDailySpendCapUsd: () => number;
  embeddingDailySpendCapUsd: () => number;
  edgeDailySpendCapUsd: () => number;
  edgeTotalSpendCapUsd: () => number;
  directoryBinding: () => Bindings['DIRECTORY'];
  oauthKvBinding: () => Bindings['OAUTH_KV'];
  brainBinding: () => Bindings['BRAIN'];
};
