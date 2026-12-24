import type { BrainStore } from '../brain-store';
import type { BrainStub } from '../brain-stub';
import { BindingName } from '../configuration';
import { requiredBindingOf } from './environment';
import { preparationInstanceNameOf } from '../brain-routing';
import type { PreparationInstance } from '../media-preparation-port';

function brainStubOf({ namespace, ownerId }: { namespace: DurableObjectNamespace<BrainStore>; ownerId: string }): BrainStub {
  return namespace.get(namespace.idFromName(ownerId));
}

export function brainStubInEnvironmentOf({ env, ownerId }: { env: Cloudflare.Env; ownerId: string }): BrainStub {
  return brainStubOf({ namespace: requiredBindingOf({ env, name: BindingName.Brain }), ownerId });
}

export function preparationStubOf({
  namespace,
  instance,
}: {
  namespace: NonNullable<Cloudflare.Env['MEDIA_PREPARER']>;
  instance: PreparationInstance;
}) {
  return namespace.get(namespace.idFromName(preparationInstanceNameOf(instance)));
}
