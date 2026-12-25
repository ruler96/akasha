import { describe } from 'vitest';
import { describePauseContract } from '../test-support/pause-contract';
import { fakePause, pendingPause } from '../test-support/fake-pause';

describe('fake pause', () => {
  describePauseContract({
    implementations: [
      { name: 'fakePause', pause: fakePause },
      { name: 'pendingPause', pause: pendingPause },
    ],
  });
});
