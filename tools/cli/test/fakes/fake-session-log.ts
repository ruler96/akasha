import type { Clock } from '@akasha/core';
import type { AttemptFacts, SessionLog } from '../../src/types/session-log.types';

export type FakeSessionLog = SessionLog & { entries: AttemptFacts[] };

export function createFakeSessionLog({ clock, pid, command }: { clock: Clock; pid: number; command: string }): FakeSessionLog {
  const entries: AttemptFacts[] = [];
  const persistedLines: string[] = [];
  return {
    entries,
    async append(attempt) {
      entries.push(attempt);
      persistedLines.push(JSON.stringify({ at: new Date(clock.now()).toISOString(), pid, command, ...attempt }));
    },
    async tail({ lines }) {
      return persistedLines.slice(-lines);
    },
  };
}
