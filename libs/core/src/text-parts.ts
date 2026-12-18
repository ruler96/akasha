export type TextPart = { part: string; rest: string };

export function cutTextPartOf({ text, isLast }: { text: string; isLast: boolean }): TextPart | null {
  return text === '' || isLast ? null : null;
}

export function textPartTitleOf({ title, index, count }: { title: string; index: number; count: number }): string {
  return `${title} ${index} ${count}`;
}
