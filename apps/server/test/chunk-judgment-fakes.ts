import { ChunkKind, constantOwnerIgnoredChunkKindsOf, DEFAULT_IGNORED_CHUNK_KINDS, type OwnerIgnoredChunkKinds } from '@akasha/core';
import type { JudgmentPolicyMemory } from '../src/types/chunk-edge-runner.types';
import { EDGE_JUDGMENT_POLICY_KEY, OWNER_IGNORED_CHUNK_KINDS_KEY, OWNER_IGNORED_CHUNK_KINDS_UNKNOWN_MESSAGE } from '../src/constants';

export const FAKE_PROMPT_VERSION = 'v1';
export const FAKE_MODEL = 'fake-judge';

export function memoryJudgmentPolicyOf(): JudgmentPolicyMemory & { remembered: string[] } {
  const remembered: string[] = [];
  return {
    remembered,
    lastKey: async () => {
      const lastKey = remembered.at(-1);
      return lastKey === undefined ? null : lastKey;
    },
    remember: async ({ key }) => {
      remembered.push(key);
    },
  };
}

export function ignoredKindsOf({ ignoredKinds = DEFAULT_IGNORED_CHUNK_KINDS }: { ignoredKinds?: ChunkKind[] } = {}) {
  return constantOwnerIgnoredChunkKindsOf({ ignoredKinds });
}

export function storedIgnoredKindsOf({ storage }: { storage: DurableObjectStorage }): OwnerIgnoredChunkKinds {
  return {
    current: async () => {
      const ignoredKinds = await storage.get<ChunkKind[]>(OWNER_IGNORED_CHUNK_KINDS_KEY);
      if (ignoredKinds === undefined) throw new Error(OWNER_IGNORED_CHUNK_KINDS_UNKNOWN_MESSAGE);
      return ignoredKinds;
    },
  };
}

export function storedJudgmentPolicyOf({ storage }: { storage: DurableObjectStorage }): JudgmentPolicyMemory {
  return {
    lastKey: async () => {
      const key = await storage.get<string>(EDGE_JUDGMENT_POLICY_KEY);
      return key === undefined ? null : key;
    },
    remember: async ({ key }) => {
      await storage.put(EDGE_JUDGMENT_POLICY_KEY, key);
    },
  };
}

export async function windowSha256Of({ text }: { text: string }): Promise<string> {
  return `sha-${text.length}`;
}
