import { describe, expect, it } from 'vitest';
import { Command, USAGE } from './constants';
import { isHelpRequest, usageOfCommand } from './usage';

describe('usage', () => {
  it.each(Object.values(Command))('prints the usage of %s for its help flag', (command) => {
    expect(usageOfCommand({ command })).toMatch(new RegExp(`^usage: akasha ${command}\\b`));
  });

  it('prints every command usage for an unknown command', () => {
    expect(usageOfCommand({ command: 'unknown' })).toBe(USAGE);
  });

  it('prints every command usage when no command is given', () => {
    expect(usageOfCommand({ command: undefined })).toBe(USAGE);
  });

  it('recognises the help flag anywhere after the command', () => {
    expect(isHelpRequest({ argv: ['move', '--to', 'work', '--help'] })).toBe(true);
    expect(isHelpRequest({ argv: ['move', '--to', 'work'] })).toBe(false);
  });
});
