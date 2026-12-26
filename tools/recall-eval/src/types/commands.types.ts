import { type Environment, type OAuthClientPort, type ProtocolAnswerReader } from '@akasha/core';
import type { Fetcher } from '@akasha/client';

export type Network = {
  environment: Environment;
  fetcher: Fetcher;
  clock: () => number;
  readAnswer: ProtocolAnswerReader;
  oauthClient: OAuthClientPort;
};
