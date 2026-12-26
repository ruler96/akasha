import { preparationInstanceNameOf } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { preparationRequesterOf } from '../../src/adapters/object-stubs-adapter';
import { MEDIA_PREPARATION_NO_CONTAINER_MESSAGE } from '../../src/constants';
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
    const requester = preparationRequesterOf({ namespace, instanceNameOf: preparationInstanceNameOf });
    const instance = { ownerId: 'owner-one', sha256: 'b'.repeat(64) };
    const upload = await requester.send({
      instance,
      path: '/input?offset=0&mime=video%2Fmp4',
      method: HttpMethod.Put,
      body: new Uint8Array(3).buffer,
    });
    expect(await upload.json()).toEqual({ receivedBytes: 3 });
    await requester.send({ instance, path: '/start', method: HttpMethod.Post });
    const status = await requester.send({ instance, path: '/status', method: HttpMethod.Get });
    expect(status.status).toBe(404);
    expect(names).toEqual(Array.from({ length: 3 }, () => `owner-one:${'b'.repeat(64)}`));
    expect(requests).toEqual([
      { method: 'PUT', path: '/input?offset=0&mime=video%2Fmp4' },
      { method: 'POST', path: '/start' },
      { method: 'GET', path: '/status' },
    ]);
  });

  it('refuses to build a requester without a bound container', () => {
    expect(() => preparationRequesterOf({ namespace: undefined, instanceNameOf: preparationInstanceNameOf })).toThrow(
      MEDIA_PREPARATION_NO_CONTAINER_MESSAGE,
    );
  });
});
