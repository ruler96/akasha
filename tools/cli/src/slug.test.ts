import { describe, expect, it } from 'vitest';
import { slugify, uniquePath } from './slug';

describe('slugify', () => {
  it('lowercases, strips accents and joins words with dashes', () => {
    expect(slugify({ text: 'Reunião: Plano de Ação!' })).toBe('reuniao-plano-de-acao');
  });

  it('returns an empty slug when nothing usable is left', () => {
    expect(slugify({ text: '???' })).toBe('');
  });
});

describe('uniquePath', () => {
  it('adds the suffix only when the path is taken', () => {
    const taken = new Set<string>();
    const first = uniquePath({ directory: 'box', base: 'maria', suffix: '7', taken });
    const second = uniquePath({ directory: 'box', base: 'maria', suffix: '9', taken });
    expect([first, second]).toEqual(['box/maria', 'box/maria-9']);
  });

  it('names a file by its suffix when the base is empty', () => {
    expect(uniquePath({ directory: 'box', base: '', suffix: '12', taken: new Set() })).toBe('box/12');
  });
});
