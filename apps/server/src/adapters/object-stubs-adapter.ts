import type { DurableBrainStore } from './durable-brain-store';
import type { BrainStub } from '../types/brain-stub.types';
import { preparationInstanceNameOf } from '../brain-routing';
import { serverEnvironmentOf } from './environment';
import type { BrainRouter } from '../types/server-ports.types';
import type { PreparationDestroyer, PreparationInstance, PreparationRequester } from '../media-preparation-port';

type PreparationNamespace = NonNullable<Cloudflare.Env['MEDIA_PREPARER']>;

function brainStubOf({ namespace, ownerId }: { namespace: DurableObjectNamespace<DurableBrainStore>; ownerId: string }): BrainStub {
  return namespace.get(namespace.idFromName(ownerId));
}

function preparationStubOf({ namespace, instance }: { namespace: PreparationNamespace; instance: PreparationInstance }) {
  return namespace.get(namespace.idFromName(preparationInstanceNameOf(instance)));
}

export function brainRouterOf({ env }: { env: Cloudflare.Env }): BrainRouter {
  const namespace = serverEnvironmentOf({ env }).brainBinding();
  return ({ ownerId }) => brainStubOf({ namespace, ownerId });
}

export function preparationRequesterOf({ namespace }: { namespace: PreparationNamespace }): PreparationRequester {
  return {
    send: ({ instance, url, method, body, headers }) => preparationStubOf({ namespace, instance }).fetch(url, { method, body, headers }),
  };
}

export function preparationDestroyerOf({ namespace }: { namespace: PreparationNamespace }): PreparationDestroyer {
  return {
    destroy: (instance) => preparationStubOf({ namespace, instance }).destroyInstance(),
  };
}
