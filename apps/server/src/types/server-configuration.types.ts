export type ServerConfiguration = {
  trustedRedirectUris: string;
  operatorToken: string | null;
  publicOrigin: string;
  modelGatewayBaseUrl: string;
};
