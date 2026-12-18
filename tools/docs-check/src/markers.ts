import { GeneratedBlock } from './constants';
import { capturesOf } from './documents';
import { renderGeneratedBlock } from './generated-blocks';

const BLOCK_PATTERN = /<!-- generated:([a-z-]+) -->\n?[\s\S]*?<!-- \/generated:\1 -->/g;

export function generatedBlockOpening({ block }: { block: GeneratedBlock }): string {
  return `<!-- generated:${block} -->`;
}

export function generatedBlockClosing({ block }: { block: GeneratedBlock }): string {
  return `<!-- /generated:${block} -->`;
}

export function blockOf({ name }: { name: string }): GeneratedBlock {
  const block = Object.values(GeneratedBlock).find((candidate) => candidate === name);
  if (block === undefined) throw new Error(`Unknown generated block: ${name}`);
  return block;
}

export function generatedBlocksIn({ text }: { text: string }): GeneratedBlock[] {
  return capturesOf({ pattern: BLOCK_PATTERN, text }).map((name) => blockOf({ name }));
}

export function regenerate({ text }: { text: string }): string {
  return text.replace(BLOCK_PATTERN, (_match, name: string) => {
    const block = blockOf({ name });
    return `${generatedBlockOpening({ block })}\n${renderGeneratedBlock({ block })}\n${generatedBlockClosing({ block })}`;
  });
}
