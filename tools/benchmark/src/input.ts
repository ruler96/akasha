import type { FileSystem } from './file-system-port';
import type { GoldItem } from '@akasha/core';
import { GOLD_PATH } from './paths';
import type { InputItem } from './types/input.types';

export function loadGold({ fileSystem }: { fileSystem: FileSystem }): GoldItem[] {
  return JSON.parse(fileSystem.readText({ path: GOLD_PATH })) as GoldItem[];
}

export function toInputItem({ item }: { item: GoldItem }): InputItem {
  return { id: item.id, mediaType: item.mediaType, text: item.groundTruthText };
}
