import type { VerificationDecision } from '@akasha/core';

type MediaRange = { offset: number; length: number };
export type ReadMedia = ({ sha256, range }: { sha256: string; range: MediaRange | null }) => Promise<ArrayBuffer | null>;
export type MediaVerifier = ({ text }: { text: string }) => Promise<VerificationDecision | null>;
