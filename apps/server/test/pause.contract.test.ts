import { describePauseContract } from '../../../libs/core/test/contract/pause-contract';
import { describe } from 'vitest';
import { systemPauseOf } from './adapters/system-pause';

describe('Pause port', () => {
  describePauseContract({ implementations: [{ name: 'systemPause', pause: systemPauseOf() }] });
});
