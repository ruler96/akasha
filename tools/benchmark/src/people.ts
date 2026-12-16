import { containsTerm, normalizeText, type PersonMention } from '@akasha/core';
import { PERSONA } from './persona';

const CANONICAL_BY_ALIAS = new Map<string, string>(
  PERSONA.people.flatMap((person) => person.aliases.map((alias): [string, string] => [normalizeText({ text: alias }), person.canonical])),
);

export function resolveCanonical({ mention, predictedCanonical }: { mention: string; predictedCanonical: string }): string {
  const canonicalByAlias = CANONICAL_BY_ALIAS.get(normalizeText({ text: mention }));
  if (canonicalByAlias === undefined) return predictedCanonical;
  return canonicalByAlias;
}

export function detectPeople({ text }: { text: string }): PersonMention[] {
  const normalizedText = normalizeText({ text });
  return PERSONA.people.flatMap((person): PersonMention[] => {
    const foundAlias = [...person.aliases]
      .sort((first, second) => second.length - first.length)
      .find((alias) => containsTerm({ normalizedText, term: alias }));
    if (foundAlias === undefined) return [];
    return [{ canonical: person.canonical, mention: foundAlias }];
  });
}
