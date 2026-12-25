import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { httpFetchOf, pauseOf } from './adapters/node-adapters';
import { KIBIBYTE, SAMPLE_INTERVAL_MILLISECONDS, STAT_UNITS, WORKERD_COMMAND } from './run-constants';

export const httpFetch = httpFetchOf();

export const pause = pauseOf();

export const pauseSignal = new AbortController().signal;

export const execute = promisify(execFile);

async function processRows(): Promise<{ pid: number; parent: number; rss: number; command: string }[]> {
  const { stdout } = await execute('ps', ['-A', '-o', 'pid=,ppid=,rss=,comm=']);
  return stdout
    .split('\n')
    .map((line) => line.trim().split(/\s+/))
    .filter((columns) => columns.length >= 4)
    .map(([pid, parent, rss, ...command]) => ({ pid: Number(pid), parent: Number(parent), rss: Number(rss), command: command.join(' ') }));
}

function descendantsOf({ rows, rootPid }: { rows: Awaited<ReturnType<typeof processRows>>; rootPid: number }): number[] {
  const expand = (known: number[]): number[] => {
    const next = [...new Set([...known, ...rows.filter((row) => known.includes(row.parent)).map((row) => row.pid)])];
    return next.length === known.length ? known : expand(next);
  };
  return expand([rootPid]);
}

export async function workerMebibytes({ rootPid }: { rootPid: number }): Promise<number> {
  const rows = await processRows();
  const family = descendantsOf({ rows, rootPid });
  const kibibytes = rows.filter((row) => family.includes(row.pid) && row.command.includes(WORKERD_COMMAND)).map((row) => row.rss);
  return Math.max(0, ...kibibytes) / KIBIBYTE;
}

export async function runningContainers(): Promise<string[]> {
  const { stdout } = await execute('docker', ['ps', '--format', '{{.ID}}']);
  return stdout.split('\n').filter((identifier) => identifier !== '');
}

export async function containerMebibytes({ identifiers }: { identifiers: string[] }): Promise<number> {
  if (identifiers.length === 0) return 0;
  const { stdout } = await execute('docker', ['stats', '--no-stream', '--format', '{{.MemUsage}}', ...identifiers]);
  const usages = stdout
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => {
      const match = /^([\d.]+)([A-Za-z]+)/.exec(line);
      if (match === null) throw new Error(`Unreadable memory usage: ${line}`);
      const [, amount, unit] = match;
      if (amount === undefined || unit === undefined || STAT_UNITS[unit] === undefined) throw new Error(`Unreadable memory usage: ${line}`);
      return Number(amount) * STAT_UNITS[unit];
    });
  return Math.max(0, ...usages);
}

export function startSampler({ sample }: { sample: () => Promise<number> }): { stop: () => Promise<number> } {
  const state = { peak: 0, running: true };
  const loop = (async () => {
    while (state.running) {
      state.peak = Math.max(state.peak, await sample().catch(() => 0));
      await pause({ milliseconds: SAMPLE_INTERVAL_MILLISECONDS, signal: pauseSignal });
    }
  })();
  return {
    stop: async () => {
      state.running = false;
      await loop;
      return state.peak;
    },
  };
}
