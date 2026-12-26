import { type Pause } from '@akasha/core';
import { type PreparationContainer } from '../preparation-container-port';

export type MediaPreparationCoreInput = { container: () => PreparationContainer | undefined; pause: Pause };
