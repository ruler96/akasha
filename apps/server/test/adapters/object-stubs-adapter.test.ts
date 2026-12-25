import { describe, expect, it } from 'vitest';
import { preparationRequesterOf } from '../../src/adapters/object-stubs-adapter';
import { HttpMethod } from '../../src/enums';

describe('the preparation container stub', () => {
  it('talks to the container through the object of that instance name, over the HTTP contract', async () => {
    const names: string[] = [];
    const requests: { method: string; path: string }[] = [];
    const namespace = {
      idFromName: (name: string) => {
        names.push(name);
        return name;
      },
      get: () => ({
        fetch: async (url: string, init: RequestInit) => {
          const { pathname, search } = new URL(url);
          requests.push({ method: String(init.method), path: `${pathname}${search}` });
          if (pathname === '/status') return new Response(null, { status: 404 });
          if (pathname === '/input') return Response.json({ receivedBytes: 3 });
          return new Response(null, { status: 202 });
        },
      }),
    } as unknown as NonNullable<Cloudflare.Env['MEDIA_PREPARER']>;
    const requester = preparationRequesterOf({ namespace });
    const instance = { ownerId: 'owner-one', sha256: 'b'.repeat(64) };
    const upload = await requester.send({
      instance,
      url: 'http://container/input?offset=0&mime=video%2Fmp4',
      method: HttpMethod.Put,
      body: new Uint8Array(3).buffer,
    });
    expect(await upload.json()).toEqual({ receivedBytes: 3 });
    await requester.send({ instance, url: 'http://container/start', method: HttpMethod.Post });
    const status = await requester.send({ instance, url: 'http://container/status', method: HttpMethod.Get });
    expect(status.status).toBe(404);
    expect(names).toEqual(Array.from({ length: 3 }, () => `owner-one:${'b'.repeat(64)}`));
    expect(requests).toEqual([
      { method: 'PUT', path: '/input?offset=0&mime=video%2Fmp4' },
      { method: 'POST', path: '/start' },
      { method: 'GET', path: '/status' },
    ]);
  });

  it('names the container by owner and original, so two owners never share one', async () => {
    const names: string[] = [];
    const namespace = {
      idFromName: (name: string) => {
        names.push(name);
        return name;
      },
      get: () => ({ fetch: async () => new Response(null, { status: 202 }) }),
    } as unknown as NonNullable<Cloudflare.Env['MEDIA_PREPARER']>;
    const requester = preparationRequesterOf({ namespace });
    const original = 'c'.repeat(64);
    await requester.send({ instance: { ownerId: 'owner-one', sha256: original }, url: 'http://container/start', method: HttpMethod.Post });
    await requester.send({ instance: { ownerId: 'owner-two', sha256: original }, url: 'http://container/start', method: HttpMethod.Post });
    expect(names).toEqual([`owner-one:${original}`, `owner-two:${original}`]);
  });
});
