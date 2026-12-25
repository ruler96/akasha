export type StoredCredentials = { url: string; clientId: string; refreshToken: string };

export type Keychain = {
  isAvailable: boolean;
  read: (target: { host: string }) => Promise<StoredCredentials | null>;
  write: (target: { host: string; credentials: StoredCredentials }) => Promise<void>;
  remove: (target: { host: string }) => Promise<void>;
};
