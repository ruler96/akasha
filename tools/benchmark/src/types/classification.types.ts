import type { Classification } from '@akasha/core';
import type { FailureReason } from '../classification';

export type ClassificationResult = Classification & { id: string; injectionSuspected: boolean };

export type OutputFailure = { id: string; reason: FailureReason; detail?: string };

export type BatchResult = { results: ClassificationResult[]; failures: OutputFailure[] };
