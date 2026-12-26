import type { PreparationInput, PreparedMedia, PreparedRendition, TilingInput } from './types/media-preparer.types';
export type MediaPreparation = (input: PreparationInput) => Promise<PreparedMedia>;

export type MediaPreparer = (input: PreparationInput) => Promise<PreparedRendition[]>;

export type MediaTiler = (input: TilingInput) => Promise<PreparedRendition[]>;
