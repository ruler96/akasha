import type { Random } from '@akasha/core';

const FAKE_FRACTION = 0;
const FAKE_UUID_PREFIX = 'fake-uuid-';
let uuidSequence = 0;

export const fakeRandom: Random = {
  uuid: () => {
    uuidSequence += 1;
    return `${FAKE_UUID_PREFIX}${uuidSequence}`;
  },
  fraction: () => FAKE_FRACTION,
  bytes: ({ length }) => new Uint8Array(length),
};
