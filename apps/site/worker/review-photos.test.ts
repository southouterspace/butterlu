import { describe, expect, test } from 'bun:test';
import type { Env } from './env';
import { serveReviewPhoto } from './review-photos';

const stored = new Map([['card/0123456789abcdef.webp', new Uint8Array([1, 2, 3])]]);
const obj = (key: string) => {
  const bytes = stored.get(key);
  return bytes ? { size: bytes.length, httpEtag: '"e1"', body: new Blob([bytes]).stream() } : null;
};
const bucket = { get: async (k: string) => obj(k), head: async (k: string) => { const o = obj(k); if (o) delete (o as { body?: unknown }).body; return o; } };
const env = { REVIEW_PHOTOS: bucket } as unknown as Env;
const get = (path: string, init?: RequestInit, e = env) => serveReviewPhoto(new Request(`https://shop.test${path}`, init), e);

describe('serveReviewPhoto', () => {
  test('serves a stored photo as a long-cached webp', async () => {
    const res = await get('/review-photos/card/0123456789abcdef.webp');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/webp');
    expect(res.headers.get('cache-control')).toContain('immutable');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });
  test('HEAD has headers and no body', async () => {
    const res = await get('/review-photos/card/0123456789abcdef.webp', { method: 'HEAD' });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-length')).toBe('3');
  });
  test('304 when the etag matches', async () => {
    expect((await get('/review-photos/card/0123456789abcdef.webp', { headers: { 'If-None-Match': 'W/"e1", "x"' } })).status).toBe(304);
    const other = await get('/review-photos/card/0123456789abcdef.webp', { headers: { 'If-None-Match': '"old"' } });
    expect(other.status).toBe(200);
    expect(new Uint8Array(await other.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });
  test('404 for a missing photo, a bad path, or no bucket', async () => {
    expect((await get('/review-photos/full/0123456789abcdef.webp')).status).toBe(404);
    expect((await get('/review-photos/card/../x.webp')).status).toBe(404);
    expect((await get('/review-photos/card/0123456789abcdef.webp', undefined, {} as Env)).status).toBe(404);
  });
});
