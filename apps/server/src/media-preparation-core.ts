import type { Pause } from '@akasha/core';
import {
  MEDIA_PREPARATION_CONTAINER_ORIGIN,
  MEDIA_PREPARATION_INACTIVITY_MILLISECONDS,
  MEDIA_PREPARATION_NO_CONTAINER_MESSAGE,
  MEDIA_PREPARATION_PORT_ATTEMPTS,
  MEDIA_PREPARATION_PORT_DELAY_MILLISECONDS,
  MEDIA_PREPARATION_PORT_UNREACHABLE_MESSAGE,
  MEDIA_PREPARATION_STATUS_PATH,
} from './constants';
import { HttpMethod, HttpStatus } from './enums';

export type PreparationContainer = {
  readonly running: boolean;
  start(): void;
  setInactivityTimeout(milliseconds: number): Promise<void>;
  destroy(): Promise<void>;
  fetchPort(input: Request | string): Promise<Response>;
};

export type MediaPreparationCoreInput = { container: () => PreparationContainer | undefined; pause: Pause };

export type MediaPreparationContainerPort = Pick<MediaPreparationCore, 'destroyInstance' | 'fetch'>;

export class MediaPreparationCore {
  private readonly currentContainer: () => PreparationContainer | undefined;
  private readonly pause: Pause;
  private readonly neverAbortedSignal = new AbortController().signal;

  constructor({ container, pause }: MediaPreparationCoreInput) {
    this.currentContainer = container;
    this.pause = pause;
  }

  private containerOf(): PreparationContainer {
    const container = this.currentContainer();
    if (container === undefined) throw new Error(MEDIA_PREPARATION_NO_CONTAINER_MESSAGE);
    return container;
  }

  private async waitForPort({ container, attemptsLeft }: { container: PreparationContainer; attemptsLeft: number }): Promise<void> {
    if (attemptsLeft === 0) throw new Error(MEDIA_PREPARATION_PORT_UNREACHABLE_MESSAGE);
    const reachable = await container
      .fetchPort(`${MEDIA_PREPARATION_CONTAINER_ORIGIN}${MEDIA_PREPARATION_STATUS_PATH}`)
      .then(() => true)
      .catch(() => false);
    if (reachable) return;
    await this.pause({ milliseconds: MEDIA_PREPARATION_PORT_DELAY_MILLISECONDS, signal: this.neverAbortedSignal });
    return this.waitForPort({ container, attemptsLeft: attemptsLeft - 1 });
  }

  private async ensureRunning({ container }: { container: PreparationContainer }): Promise<void> {
    if (container.running) return;
    container.start();
    await container.setInactivityTimeout(MEDIA_PREPARATION_INACTIVITY_MILLISECONDS);
    await this.waitForPort({ container, attemptsLeft: MEDIA_PREPARATION_PORT_ATTEMPTS });
  }

  async destroyInstance(): Promise<void> {
    const container = this.currentContainer();
    if (container === undefined || !container.running) return;
    await container.destroy();
  }

  async fetch(request: Request): Promise<Response> {
    const container = this.containerOf();
    if (request.method === HttpMethod.Delete && !container.running) return new Response(null, { status: HttpStatus.Ok });
    await this.ensureRunning({ container });
    const response = await container.fetchPort(request);
    if (request.method === HttpMethod.Delete) await container.destroy();
    return response;
  }
}
