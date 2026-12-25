import type { Verifier } from '@akasha/core';
import { armJevVerifier } from '../worker-entry';

export function armVerifierOf({ verifier }: { verifier: Verifier | null }): void {
  armJevVerifier({ verifier });
}
