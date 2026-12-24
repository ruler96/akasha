import type { BrainStore } from '../brain-store';
import type { BrainStub } from '../brain-stub';
import type { BrainRouter } from '../server-ports';

function brainStubOf({ namespace, ownerId }: { namespace: DurableObjectNamespace<BrainStore>; ownerId: string }): BrainStub {
  return namespace.get(namespace.idFromName(ownerId));
}

export function brainRouterOf({ namespace }: { namespace: DurableObjectNamespace<BrainStore> }): BrainRouter {
  return ({ ownerId }) => brainStubOf({ namespace, ownerId });
}
