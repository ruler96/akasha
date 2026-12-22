import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WATCH_USAGE } from './constants';
import { WatchAction, parseWatchCommandLine } from './watch-command';

describe('parseWatchCommandLine', () => {
  it('reads add with the folder and the box it goes to', () => {
    expect(parseWatchCommandLine({ argv: ['watch', 'add', 'Receipts', '--box', 'home'] })).toEqual({
      action: WatchAction.Add,
      folder: resolve('Receipts'),
      box: 'home',
    });
  });

  it('refuses add without a box, because the box is never guessed', () => {
    expect(() => parseWatchCommandLine({ argv: ['watch', 'add', 'Receipts'] })).toThrow(WATCH_USAGE);
  });

  it('reads run as a loop, and run --once as a single cycle', () => {
    expect(parseWatchCommandLine({ argv: ['watch', 'run'] })).toEqual({ action: WatchAction.Run, once: false });
    expect(parseWatchCommandLine({ argv: ['watch', 'run', '--once'] })).toEqual({ action: WatchAction.Run, once: true });
    expect(parseWatchCommandLine({ argv: ['watch', 'status'] })).toEqual({ action: WatchAction.Status });
    expect(parseWatchCommandLine({ argv: ['watch', 'install'] })).toEqual({ action: WatchAction.Install });
  });
});
