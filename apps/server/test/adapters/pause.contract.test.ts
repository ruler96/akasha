import { describePauseContract } from '../../../../libs/core/test/contract/pause-contract';
import { describe } from 'vitest';
import { systemPause } from '../../src/adapters/pause-adapter';

describe('Pause port', () => {
  describePauseContract({ implementations: [{ name: 'systemPause', pause: systemPause }] });
});
