export type PortSource = { file: string; text: string };
export type Port = { name: string; systemName: string; file: string };

const CORE_SOURCE_PREFIX = 'libs/core/src/';
const TYPE_EXPORT_PREFIX = 'export type ';
const PORT_SECTION_HEADING = '## Ports';
const SECTION_PREFIX = '## ';
const PORT_ROW_PATTERN = /^\| `(\w+)` \| `(\w+)` \| `([^`]+)` \|$/;

function systemNameOf({ name }: { name: string }): string {
  return `system${name}`;
}

function typeNamesOf({ text }: { text: string }): string[] {
  return text
    .split('\n')
    .filter((line) => line.startsWith(TYPE_EXPORT_PREFIX))
    .map((line) => line.slice(TYPE_EXPORT_PREFIX.length).replace(/[\s=<{;].*$/, ''));
}

function isImplementedIn({ name, sources }: { name: string; sources: PortSource[] }): boolean {
  const pattern = new RegExp(`^export (?:const|function) ${systemNameOf({ name })}\\b`, 'm');
  return sources.some(({ text }) => pattern.test(text));
}

export function portsOf({ sources }: { sources: PortSource[] }): Port[] {
  return sources
    .filter(({ file }) => file.startsWith(CORE_SOURCE_PREFIX))
    .flatMap(({ file, text }) =>
      typeNamesOf({ text })
        .filter((name) => isImplementedIn({ name, sources }))
        .map((name) => ({ name, systemName: systemNameOf({ name }), file })),
    );
}

export function portRowsOf({ text }: { text: string }): Port[] {
  const lines = text.split('\n');
  const headingIndex = lines.indexOf(PORT_SECTION_HEADING);
  if (headingIndex === -1) throw new Error('Decision record has no Ports section');
  const afterHeading = lines.slice(headingIndex + 1);
  const nextSectionIndex = afterHeading.findIndex((line) => line.startsWith(SECTION_PREFIX));
  const sectionLines = nextSectionIndex === -1 ? afterHeading : afterHeading.slice(0, nextSectionIndex);
  return sectionLines.flatMap((line) => {
    const match = PORT_ROW_PATTERN.exec(line);
    if (match === null) return [];
    const [, name, systemName, file] = match;
    if (name === undefined || systemName === undefined || file === undefined) throw new Error(`Malformed port row: ${line}`);
    return [{ name, systemName, file }];
  });
}
