import type { EdgeOriginRequest, EdgeOriginRetirementRequest } from './types/edge-origin.types';

import type { WriteOperation } from './types/unit-of-work.types';

export type EdgeOriginRepository = {
  originOperation: (request: EdgeOriginRequest) => WriteOperation;
  retireOlderOriginsOperation: (request: EdgeOriginRetirementRequest) => WriteOperation;
};
