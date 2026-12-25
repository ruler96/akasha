import { nodeFetchOf, nodeInheritedEnvironmentOf, nodePauseOf, nodeRandomOf } from './adapters/e2e-adapters';
import type { E2ePorts } from './ports';

export const e2ePorts: E2ePorts = {
  fetcher: nodeFetchOf(),
  random: nodeRandomOf(),
  pause: nodePauseOf(),
  inheritedEnvironment: nodeInheritedEnvironmentOf(),
};
