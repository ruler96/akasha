import type { ServerStores } from '../src/server-stores';
import { serverStoresOf } from '../src/adapters/server-stores';
import { capabilityUseCases } from '../src/capability-use-cases';

export function storesOf({ env }: { env: Cloudflare.Env }): ServerStores {
  return serverStoresOf({ env, useCases: capabilityUseCases });
}
