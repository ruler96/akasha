import type { DurableBrainStore } from './durable-brain-store';
import { type BrainStub } from '../types/brain-stub.types';
import { serverEnvironmentOf } from './environment';
import { type BrainRouter } from '../types/server-ports.types';
import type { PreparationDestroyer, PreparationInstance, PreparationInstanceNameOf, PreparationRequester } from '../media-preparation-port';

type PreparationNamespace = NonNullable<Cloudflare.Env['MEDIA_PREPARER']>;

function brainStubOf({ namespace, ownerId }: { namespace: DurableObjectNamespace<DurableBrainStore>; ownerId: string }): BrainStub {
  return namespace.get(namespace.idFromName(ownerId));
}

function preparationStubOf({
  namespace,
  instanceNameOf,
  instance,
}: {
  namespace: PreparationNamespace;
  instanceNameOf: PreparationInstanceNameOf;
  instance: PreparationInstance;
}) {
  return namespace.get(namespace.idFromName(instanceNameOf(instance)));
}

export function brainRouterOf({ env }: { env: Cloudflare.Env }): BrainRouter {
  const namespace = serverEnvironmentOf({ env }).brainBinding();
  return ({ ownerId }) => brainStubOf({ namespace, ownerId });
}

export function preparationRequesterOf({
  namespace,
  instanceNameOf,
}: {
  namespace: PreparationNamespace;
  instanceNameOf: PreparationInstanceNameOf;
}): PreparationRequester {
  return {
    send: ({ instance, url, method, body, headers }) =>
      preparationStubOf({ namespace, instanceNameOf, instance }).fetch(url, { method, body, headers }),
  };
}

export function preparationDestroyerOf({
  namespace,
  instanceNameOf,
}: {
  namespace: PreparationNamespace;
  instanceNameOf: PreparationInstanceNameOf;
}): PreparationDestroyer {
  return {
    destroy: (instance) => preparationStubOf({ namespace, instanceNameOf, instance }).destroyInstance(),
  };
}
