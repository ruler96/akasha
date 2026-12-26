import { type Pause } from '@akasha/core';

export type PreparationContainer = {
  readonly running: boolean;
  start(): void;
  setInactivityTimeout(milliseconds: number): Promise<void>;
  destroy(): Promise<void>;
  fetchPort(input: Request | string): Promise<Response>;
  isReachable(): Promise<boolean>;
};

export type MediaPreparationCoreInput = { container: () => PreparationContainer | undefined; pause: Pause };
