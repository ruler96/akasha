import { stoppedReasonOf, type CommandStop } from '@akasha/core';
import type { PreparationInput, PreparedMedia, PreparedRendition, TilingInput } from './types/media-preparer.types';
export type MediaPreparation = (input: PreparationInput) => Promise<PreparedMedia>;

export type MediaPreparer = (input: PreparationInput) => Promise<PreparedRendition[]>;

export type MediaTiler = (input: TilingInput) => Promise<PreparedRendition[]>;

export class MediaToolFailedError extends Error {
  readonly tool: string;
  readonly reason: string;

  constructor({ tool, label, reason }: { tool: string; label: string; reason: string }) {
    super(`${tool} failed on media ${label}: ${reason}`);
    this.tool = tool;
    this.reason = reason;
  }
}

export class MediaToolStoppedError extends MediaToolFailedError {
  constructor({ tool, label, outcome }: { tool: string; label: string; outcome: CommandStop }) {
    super({ tool, label, reason: stoppedReasonOf({ outcome }) });
  }
}
