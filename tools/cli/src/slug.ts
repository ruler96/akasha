import { SLUG_MAX_LENGTH, SLUG_SEPARATOR } from './constants';

const DIACRITICS = /\p{Diacritic}/gu;
const NON_ALPHANUMERIC = /[^a-z0-9]+/g;
const EDGE_SEPARATORS = /^-+|-+$/g;

export function slugify({ text }: { text: string }): string {
  return text
    .normalize('NFD')
    .replace(DIACRITICS, '')
    .toLowerCase()
    .replace(NON_ALPHANUMERIC, SLUG_SEPARATOR)
    .slice(0, SLUG_MAX_LENGTH)
    .replace(EDGE_SEPARATORS, '');
}

export function uniquePath({
  directory,
  base,
  suffix,
  taken,
}: {
  directory: string;
  base: string;
  suffix: string;
  taken: Set<string>;
}): string {
  const stem = base === '' ? suffix : base;
  const path = `${directory}/${stem}`;
  const unique = taken.has(path) ? `${path}${SLUG_SEPARATOR}${suffix}` : path;
  taken.add(unique);
  return unique;
}
