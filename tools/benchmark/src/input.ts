import { readFileSync } from 'node:fs';
import type { GoldItem, MediaType } from '@akasha/core';
import { GOLD_PATH } from './paths';

export type InputItem = { id: string; mediaType: MediaType; text: string };

export function loadGold(): GoldItem[] {
  return JSON.parse(readFileSync(GOLD_PATH, 'utf8')) as GoldItem[];
}

export function toInputItem({ item }: { item: GoldItem }): InputItem {
  return { id: item.id, mediaType: item.mediaType, text: item.groundTruthText };
}
