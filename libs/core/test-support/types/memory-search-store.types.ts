import { SearchKind } from '../../src';
import type { SeedBox } from './search-store.types';

export type SeededBox = SeedBox & { id: number };

export type SeededSource = {
  sourceId: string;
  box: SeededBox;
  title: string;
  text: string;
  originalDate: string | null;
  injectionSuspected: boolean;
};

export type MemoryRow = { kind: SearchKind; reference: number; sourceId: string; text: string; position: number | null };

export type MemoryChunk = { rowId: number; sourceId: string; model: string; vector: string; box: SeededBox };

export type MemoryFailure = { attempts: number; nextAttemptAt: number; failure: string };
