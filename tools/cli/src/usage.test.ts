import { DEFAULT_LOCALE, PORTUGUESE_LOCALE } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { Command } from './constants';
import { isHelpRequest, usageOfCommand } from './usage';

describe('usage', () => {
  it.each(Object.values(Command))('prints the usage of %s for its help flag', (command) => {
    expect(usageOfCommand({ command, locale: DEFAULT_LOCALE })).toMatch(new RegExp(`^usage: akasha ${command}\\b`));
  });

  it.each(Object.values(Command))('prints the usage of %s in Portuguese, keeping the command and its flags', (command) => {
    const english = usageOfCommand({ command, locale: DEFAULT_LOCALE });
    expect(usageOfCommand({ command, locale: PORTUGUESE_LOCALE })).toBe(english.replace(/^usage:/, 'uso:'));
  });

  it('prints every command usage for an unknown command', () => {
    const everyUsage = usageOfCommand({ command: 'unknown', locale: DEFAULT_LOCALE });
    expect(everyUsage).toContain('usage: akasha export');
    expect(everyUsage).toContain('usage: akasha setup');
    expect(usageOfCommand({ command: 'unknown', locale: PORTUGUESE_LOCALE })).toContain('uso: akasha export');
  });

  it('prints every command usage when no command is given', () => {
    expect(usageOfCommand({ command: undefined, locale: DEFAULT_LOCALE })).toBe(
      usageOfCommand({ command: 'unknown', locale: DEFAULT_LOCALE }),
    );
  });

  it('recognises the help flag anywhere after the command', () => {
    expect(isHelpRequest({ argv: ['move', '--to', 'work', '--help'] })).toBe(true);
    expect(isHelpRequest({ argv: ['move', '--to', 'work'] })).toBe(false);
  });
});
