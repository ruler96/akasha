export type GrantStore = {
  storedGrantOf: ({ key }: { key: string }) => Promise<unknown>;
};

export type GrantRevocationPort = {
  revokeGrant: ({ grantId }: { grantId: string }) => Promise<void>;
  deleteSelection: ({ grantId }: { grantId: string }) => Promise<void>;
};
