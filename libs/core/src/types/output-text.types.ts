import type { OutputFallbackReason } from '../output-text';

export type OutputText = { text: string; usedLocale: string; reason: OutputFallbackReason | null };
