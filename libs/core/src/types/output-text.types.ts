import type { OutputFallbackReason } from '../output-text';
import type { OutputTextKey } from '../output-text';

export type OutputText = { text: string; usedLocale: string; reason: OutputFallbackReason | null };

export type OutputTexts = Record<OutputTextKey, string>;
