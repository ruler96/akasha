import { describe, expect, it } from 'vitest';
import { MediaMime } from '@akasha/core';

const PARAMETER_SEPARATOR = ';';

describe('media types', () => {
  it('never carry parameters, because the server rejects them on uploads and renditions', () => {
    expect(Object.values(MediaMime).filter((mime) => mime.includes(PARAMETER_SEPARATOR))).toEqual([]);
  });
});
