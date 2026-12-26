import { type GrantStore } from '../types/grants.types';

export function grantStoreOf({ namespace }: { namespace: KVNamespace }): GrantStore {
  return {
    storedGrantOf: ({ key }) => namespace.get(key, { type: 'json' }),
  };
}
