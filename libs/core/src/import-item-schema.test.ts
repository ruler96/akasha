import { describe, expect, it } from 'vitest';
import { importItemSchema } from './import-item-schema';
import { MediaType } from './contract';
import { TEXT_MAX_LENGTH } from './constants';

const validItem = {
  externalReference: 'diary:one',
  originalDate: '2020-01-01',
  box: 'work-personal',
  sourceType: MediaType.Note,
  title: 'one',
  text: 'Texto',
  model: 'importer-test',
};

describe('importItemSchema', () => {
  it('accepts an item with the required fields', () => {
    expect(importItemSchema.parse(validItem)).toMatchObject({ externalReference: 'diary:one', media: [] });
  });

  it('refuses an unknown source type, a bad date and a text over the limit', () => {
    expect(importItemSchema.safeParse({ ...validItem, sourceType: 'diary' }).success).toBe(false);
    expect(importItemSchema.safeParse({ ...validItem, originalDate: 'yesterday' }).success).toBe(false);
    expect(importItemSchema.safeParse({ ...validItem, text: 'a'.repeat(TEXT_MAX_LENGTH + 1) }).success).toBe(false);
  });
});
