import { type JudgmentPolicyMemory } from '../judgment-policy-memory-port';
import { EDGE_JUDGMENT_POLICY_KEY } from '../constants';

export function storedJudgmentPolicyMemoryOf({ storage }: { storage: DurableObjectStorage }): JudgmentPolicyMemory {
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
