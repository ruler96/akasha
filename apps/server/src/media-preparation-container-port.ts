import { type MediaPreparationCore } from './media-preparation-core';

export type MediaPreparationContainerPort = Pick<MediaPreparationCore, 'destroyInstance' | 'fetch'>;
