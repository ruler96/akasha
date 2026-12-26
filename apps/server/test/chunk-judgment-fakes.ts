import { ChunkKind, constantOwnerIgnoredChunkKindsOf, DEFAULT_IGNORED_CHUNK_KINDS } from '@akasha/core';
import { type JudgmentPolicyMemory } from '../src/types/chunk-edge-runner.types';
export { storedIgnoredKindsOf, storedJudgmentPolicyOf } from './adapters/stored-owner-settings';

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

export async function windowSha256Of({ text }: { text: string }): Promise<string> {
  return `sha-${text.length}`;
}
