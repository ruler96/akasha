import { describe, expect, it } from 'vitest';
import { acceptedEdgesOf, firstFieldOf } from '@akasha/core';
import { edgeResponsePolicy } from '../src/edge-response-policy';

describe('edgeResponsePolicy', () => {
  it('hands the adapter the core edge acceptance and invalid field functions', () => {
    expect(edgeResponsePolicy).toEqual({ acceptedEdgesOf, firstFieldOf });
  });
});
