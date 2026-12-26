const LOCAL_HOSTNAMES = ['localhost', '127.0.0.1', '[::1]'];

export function assertLocalOrigin({ origin }: { origin: string }): URL {
  const url = new URL(origin);
  if (!LOCAL_HOSTNAMES.includes(url.hostname)) throw new Error(`Refusing ${url.hostname}: this script only works against a local server`);
  return url;
}

const OWNER_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function existingOwnerIdOf({ value }: { value: string }): string {
  if (!OWNER_ID_PATTERN.test(value)) throw new Error('The owner id must be a uuid');
  return value;
}
