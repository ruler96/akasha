import { systemClock, type Embedder, type Verifier } from '@akasha/core';
import { BrainCore } from '../src/brain-core';
import { DurableBrainStore } from '../src/index';
import { type MediaAlarmDependencies } from '../src/types/brain-dependencies.types';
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

export function armVerifier({ verifier }: { verifier: Verifier | null }): void {
  armedJevVerifier = verifier;
}

export function armSqlErrorCause({ exposed }: { exposed: boolean }): void {
  armedExposeSqlErrorCause = exposed;
}

export class BrainStore extends DurableBrainStore {
  constructor(state: DurableObjectState, env: Cloudflare.Env) {
    const exposeSqlErrorCause = () => armedExposeSqlErrorCause;
    const production = brainDependenciesOf({ storage: state.storage, env, exposeSqlErrorCause });
    super(state, env, {
      exposeSqlErrorCause,
      clock: systemClock,
      brainOf: ({ runtime, database }) =>
        new BrainCore({
          runtime,
          database,
          dependencies: {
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
          },
        }),
    });
  }
}
