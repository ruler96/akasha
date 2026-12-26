import { describePauseContract } from '../../../../libs/core/test/contract/pause-contract';
import { describe } from 'vitest';
import { systemPause } from '@akasha/timing';

describe('Pause port', () => {
  describePauseContract({ implementations: [{ name: 'systemPause', pause: systemPause }] });
});
