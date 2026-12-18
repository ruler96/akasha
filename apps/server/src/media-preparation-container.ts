import { DurableObject } from 'cloudflare:workers';
import {
  MEDIA_PREPARATION_CONTAINER_IMAGE_NAME,
  MEDIA_PREPARATION_CONTAINER_ORIGIN,
  MEDIA_PREPARATION_CONTAINER_PORT,
  MEDIA_PREPARATION_IMAGE_MISSING_MESSAGE,
  MEDIA_PREPARATION_INACTIVITY_MILLISECONDS,
  MEDIA_PREPARATION_INSTANCE_SIZE,
  MEDIA_PREPARATION_NO_CONTAINER_MESSAGE,
  MEDIA_PREPARATION_PORT_ATTEMPTS,
  MEDIA_PREPARATION_PORT_DELAY_MILLISECONDS,
  MEDIA_PREPARATION_PORT_UNREACHABLE_MESSAGE,
  MEDIA_PREPARATION_STATUS_PATH,
} from './constants';
import { HttpMethod, HttpStatus } from './enums';

export function startPreparationContainer({ container }: { container: Container }): void {
  const image = container.images[MEDIA_PREPARATION_CONTAINER_IMAGE_NAME];
  if (image === undefined) throw new Error(MEDIA_PREPARATION_IMAGE_MISSING_MESSAGE);
  container.start({ image, instance: MEDIA_PREPARATION_INSTANCE_SIZE, enableInternet: false });
}

function wait({ milliseconds }: { milliseconds: number }): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export class MediaPreparationDurableContainer extends DurableObject<Cloudflare.Env> {
  private containerOf(): Container {
    const { container } = this.ctx;
    if (container === undefined) throw new Error(MEDIA_PREPARATION_NO_CONTAINER_MESSAGE);
    return container;
  }

  private async waitForPort({ container, attemptsLeft }: { container: Container; attemptsLeft: number }): Promise<void> {
    if (attemptsLeft === 0) throw new Error(MEDIA_PREPARATION_PORT_UNREACHABLE_MESSAGE);
    const reachable = await container
      .getTcpPort(MEDIA_PREPARATION_CONTAINER_PORT)
      .fetch(`${MEDIA_PREPARATION_CONTAINER_ORIGIN}${MEDIA_PREPARATION_STATUS_PATH}`)
      .then(() => true)
      .catch(() => false);
    if (reachable) return;
    await wait({ milliseconds: MEDIA_PREPARATION_PORT_DELAY_MILLISECONDS });
    return this.waitForPort({ container, attemptsLeft: attemptsLeft - 1 });
  }

  private async ensureRunning({ container }: { container: Container }): Promise<void> {
    if (container.running) return;
    startPreparationContainer({ container });
    await container.setInactivityTimeout(MEDIA_PREPARATION_INACTIVITY_MILLISECONDS);
    await this.waitForPort({ container, attemptsLeft: MEDIA_PREPARATION_PORT_ATTEMPTS });
  }

  async destroyInstance(): Promise<void> {
    const { container } = this.ctx;
    if (container === undefined || !container.running) return;
    await container.destroy();
  }

  async fetch(request: Request): Promise<Response> {
    const container = this.containerOf();
    if (request.method === HttpMethod.Delete && !container.running) return new Response(null, { status: HttpStatus.Ok });
    await this.ensureRunning({ container });
    const response = await container.getTcpPort(MEDIA_PREPARATION_CONTAINER_PORT).fetch(request);
    if (request.method === HttpMethod.Delete) await container.destroy();
    return response;
  }
}

// NB ADR 0024: this class only keeps its migration applied; it is deleted with a deleted_classes migration once the old container application is gone.
export class MediaPreparationContainer extends DurableObject<Cloudflare.Env> {}
