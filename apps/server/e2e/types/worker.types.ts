import type { BrainStore } from '../worker';

export type E2eEnv = Omit<Cloudflare.Env, 'BRAIN'> & { BRAIN: DurableObjectNamespace<BrainStore> };
