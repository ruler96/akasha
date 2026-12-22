import { describe, expect, it } from 'vitest';
import * as client from '../src/index';

describe('runtime', () => {
  it('exports no timer: the platform injects the pause', () => {
    expect(Object.keys(client)).not.toContain('defaultPause');
  });
});
