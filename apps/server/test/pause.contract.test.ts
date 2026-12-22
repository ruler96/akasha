import { describePauseContract } from '@akasha/core/test-support';
import { describe } from 'vitest';
import { systemPause } from '../src/pause-adapter';

describe('Pause port', () => {
  describePauseContract({ implementations: [{ name: 'systemPause', pause: systemPause }] });
});
