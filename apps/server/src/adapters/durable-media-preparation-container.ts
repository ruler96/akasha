import { DurableObject } from 'cloudflare:workers';
import type { Pause } from '@akasha/core';
import {
  MEDIA_PREPARATION_CONTAINER_IMAGE_NAME,
  MEDIA_PREPARATION_CONTAINER_PORT,
  MEDIA_PREPARATION_IMAGE_MISSING_MESSAGE,
  MEDIA_PREPARATION_STATUS_PATH,
  MEDIA_PREPARATION_INSTANCE_SIZE,
} from '../constants';
import type { MediaPreparationCore } from '../media-preparation-core';
import { type MediaPreparationContainerPort } from '../media-preparation-container-port';
import { type MediaPreparationCoreInput } from '../types/media-preparation-core.types';
import { type PreparationContainer } from '../preparation-container-port';
import { MEDIA_PREPARATION_CONTAINER_ORIGIN } from './media-preparation-adapter';

export function systemPreparationContainerOf({ container }: { container: Container }): PreparationContainer {
  return {
    get running() {
      return container.running;
    },
    start() {
      const image = container.images[MEDIA_PREPARATION_CONTAINER_IMAGE_NAME];
      if (image === undefined) throw new Error(MEDIA_PREPARATION_IMAGE_MISSING_MESSAGE);
      container.start({ image, instance: MEDIA_PREPARATION_INSTANCE_SIZE, enableInternet: false });
    },
    setInactivityTimeout: (milliseconds) => container.setInactivityTimeout(milliseconds),
    destroy: () => container.destroy(),
    fetchPort: (input) => container.getTcpPort(MEDIA_PREPARATION_CONTAINER_PORT).fetch(input),
    isReachable: () =>
      container
        .getTcpPort(MEDIA_PREPARATION_CONTAINER_PORT)
        .fetch(`${MEDIA_PREPARATION_CONTAINER_ORIGIN}${MEDIA_PREPARATION_STATUS_PATH}`)
        .then(() => true)
        .catch(() => false),
  };
}

export class DurableMediaPreparationContainer extends DurableObject<Cloudflare.Env> implements MediaPreparationContainerPort {
  private readonly coreOf: (input: MediaPreparationCoreInput) => MediaPreparationCore;
  private readonly pause: Pause;

  constructor(
    state: DurableObjectState,
    env: Cloudflare.Env,
    { coreOf, pause }: { coreOf: (input: MediaPreparationCoreInput) => MediaPreparationCore; pause: Pause },
  ) {
    super(state, env);
    this.coreOf = coreOf;
    this.pause = pause;
  }

  private core(): MediaPreparationCore {
    return this.coreOf({ container: () => this.preparationContainer(), pause: this.pause });
  }

  private preparationContainer(): PreparationContainer | undefined {
    const { container } = this.ctx;
    if (container === undefined) return undefined;
    return systemPreparationContainerOf({ container });
  }

  async destroyInstance(): Promise<void> {
    return this.core().destroyInstance();
  }

  async fetch(request: Request): Promise<Response> {
    return this.core().fetch(request);
  }
}
