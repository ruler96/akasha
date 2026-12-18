import type { AttemptFacts, SessionLog } from './session-log';

export type FakeSessionLog = SessionLog & { entries: AttemptFacts[] };

export function createFakeSessionLog(): FakeSessionLog {
  const entries: AttemptFacts[] = [];
  return {
    entries,
    async append(attempt) {
      entries.push(attempt);
    },
    async tail({ lines }) {
      return entries.slice(-lines).map((entry) => JSON.stringify(entry));
    },
  };
}
