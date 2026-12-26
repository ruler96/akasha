import { type GrantStore } from '../grant-port';

export function grantStoreOf({ namespace }: { namespace: KVNamespace }): GrantStore {
  return {
    storedGrantOf: ({ key }) => namespace.get(key, { type: 'json' }),
  };
}
