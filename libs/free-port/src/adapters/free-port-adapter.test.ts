import { createServer } from 'node:net';
import { describe, expect, it } from 'vitest';
import { freePortFinderOf } from './free-port-adapter';

const PORT_COUNT = 3;

function isListening(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.once('error', () => resolve(true));
    probe.listen(port, '127.0.0.1', () => probe.close(() => resolve(false)));
  });
}

describe('freePortFinderOf', () => {
  it('returns the requested count of distinct ports', async () => {
    const ports = await freePortFinderOf().freePorts({ count: PORT_COUNT });
    expect(new Set(ports).size).toBe(PORT_COUNT);
  });

  it('releases the ports before returning them', async () => {
    const ports = await freePortFinderOf().freePorts({ count: PORT_COUNT });
    const listening = await Promise.all(ports.map((port) => isListening(port)));
    expect(listening).toEqual(ports.map(() => false));
  });

  it('returns one released port from freePort', async () => {
    const port = await freePortFinderOf().freePort();
    expect(await isListening(port)).toBe(false);
  });
});
