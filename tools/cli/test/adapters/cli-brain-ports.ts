import { brainConnectionOver } from '@akasha/client';
import type { BrainConnection, BrainSession, Fetcher } from '@akasha/core';
import { cliBrainAdaptersOf } from '../../src/cli-wiring';

export function cliBrainPortsOf({ session, fetcher }: { session: BrainSession; fetcher: Fetcher }): { brain: BrainConnection } {
  return { brain: brainConnectionOver(cliBrainAdaptersOf({ session, fetcher })) };
}
