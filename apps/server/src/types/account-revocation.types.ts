import { type AccountCapabilityPort } from './capabilities.types';

export type AccountRevocationPort = Pick<
  AccountCapabilityPort,
  'grantIds' | 'grantIdPage' | 'revokeGrants' | 'passkeyCredentialIds' | 'deletePasskey'
>;
