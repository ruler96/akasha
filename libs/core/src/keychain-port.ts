export type StoredCredentials = { url: string; clientId: string; refreshToken: string };

export type Keychain = {
  isAvailable: boolean;
  read({ host }: { host: string }): Promise<StoredCredentials | null>;
  write({ host, credentials }: { host: string; credentials: StoredCredentials }): Promise<void>;
  remove({ host }: { host: string }): Promise<void>;
};
