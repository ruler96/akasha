export type TokenSource = { token: () => Promise<string>; renew: () => Promise<string> };
