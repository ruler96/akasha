import type { Embedder, Verifier } from '@akasha/core';
import { BrainStore as CoreBrainStore } from '../src/brain-store';
import type { MediaAlarmDependencies } from '../src/brain-dependencies';
import { brainDependenciesOf } from '../src/index';
import { HASHING_EMBEDDER } from './hashing-embedder';

export * from '../src/index';
export { default } from '../src/index';

let armedDependencies: MediaAlarmDependencies | null = null;
let armedSourceEmbedder: Embedder = HASHING_EMBEDDER;
let armedJevVerifier: Verifier | null = null;
let armedExposeSqlErrorCause = true;

export function armMediaAlarm({ dependencies }: { dependencies: MediaAlarmDependencies | null }): void {
  armedDependencies = dependencies;
}

export function armSourceEmbedder({ embedder }: { embedder: Embedder }): void {
  armedSourceEmbedder = embedder;
}

export function armJevVerifier({ verifier }: { verifier: Verifier | null }): void {
  armedJevVerifier = verifier;
}

export function armSqlErrorCause({ exposed }: { exposed: boolean }): void {
  armedExposeSqlErrorCause = exposed;
}

export class BrainStore extends CoreBrainStore {
  constructor(state: DurableObjectState, env: Cloudflare.Env) {
    const production = brainDependenciesOf({ storage: state.storage, env, exposeSqlErrorCause: () => armedExposeSqlErrorCause });
    super(state, env, {
      ...production,
      get mediaAlarm() {
        return armedDependencies;
      },
      get sourceEmbedder() {
        return armedSourceEmbedder;
      },
      get sourceVerifier() {
        if (armedJevVerifier === null) return production.sourceVerifier;
        return armedJevVerifier;
      },
    });
  }
}
