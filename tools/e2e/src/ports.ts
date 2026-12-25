import type { Fetcher, Pause, Random } from '@akasha/core';

export type InheritedEnvironment = () => NodeJS.ProcessEnv;

export type E2ePorts = {
  fetcher: Fetcher;
  random: Random;
  pause: Pause;
  inheritedEnvironment: InheritedEnvironment;
};
