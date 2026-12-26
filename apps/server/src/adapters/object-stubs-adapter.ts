import type { DurableBrainStore } from './durable-brain-store';
import { type BrainStub } from '../types/brain-stub.types';
import { serverEnvironmentOf } from './environment';
import { type BrainRouter } from '../types/server-ports.types';
import type { PreparationDestroyer, PreparationInstance, PreparationRequester } from '../media-preparation-port';
import { preparationInstanceNameOf } from '@akasha/core';
import { MEDIA_PREPARATION_NO_CONTAINER_MESSAGE } from '../constants';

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

export const MEDIA_PREPARATION_CONTAINER_ORIGIN = 'http://container';

export function preparationRequesterOf({ namespace }: { namespace: PreparationNamespace | undefined }): PreparationRequester {
  if (namespace === undefined) throw new Error(MEDIA_PREPARATION_NO_CONTAINER_MESSAGE);
  return {
    send: ({ instance, path, method, body, headers }) =>
      preparationStubOf({ namespace, instance }).fetch(`${MEDIA_PREPARATION_CONTAINER_ORIGIN}${path}`, { method, body, headers }),
  };
}

export function preparationDestroyerOf({ namespace }: { namespace: PreparationNamespace }): PreparationDestroyer {
  return {
    destroy: (instance) => preparationStubOf({ namespace, instance }).destroyInstance(),
  };
}
