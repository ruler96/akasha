import { acceptedEdgesOf, firstFieldOf } from '@akasha/core';
import type { EdgeResponsePolicy } from './types/edge-response-policy.types';

export const edgeResponsePolicy: EdgeResponsePolicy = { acceptedEdgesOf, firstFieldOf };
