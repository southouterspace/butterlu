import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { BACKGROUNDS } from '@butterlu/frame';
import { ETSY_CHART, SEED, SHEET, checkPatterns, imageSize, livePatterns, patternsFrom } from '../src/catalog/patterns';
import { handleAdmin } from './admin';
import type { Env } from './env';

function fakeD1(): D1Database {
  const db = new Database(':memory:');
  const stmt = (sql: string, args: unknown[] = []) => ({
    bind: (...a: unknown[]) => stmt(sql, a),
    all: async () => ({ results: db.query(sql).all(...(args as [])) }),
    run: async () => (db.query(sql).run(...(args as [])), { success: true }),
    first: async () => db.query(sql).get(...(args as [])),
    _exec: () => db.query(sql).run(...(args as [])),
  });
  return { prepare: (sql: string) => stmt(sql), batch: async (list: ReturnType<typeof stmt>[]) => db.transaction(() => list.map((s) => s._exec()))() } as unknown as D1Database;
}

/** Just enough of R2 for put and get. */
function fakeR2(): R2Bucket {
  const store = new Map<string, { bytes: Uint8Array; type?: string }>();
  return {
    put: async (key: string, bytes: Uint8Array, o?: R2PutOptions) => void store.set(key, { bytes, type: (o?.httpMetadata as R2HTTPMetadata | undefined)?.contentType }),
    get: async (key: string) => {
      const v = store.get(key);
      return v ? { body: new Blob([v.bytes]).stream(), httpMetadata: { contentType: v.type } } : null;
    },
  } as unknown as R2Bucket;
}

const ORIGIN = 'https://s.test';
function setup(extra: Partial<Env> = {}) {
  const env = { ASSETS: { fetch: async () => new Response('') } as unknown as Fetcher, ADMIN_PASSWORD: 'pw', ORDERS: fakeD1(), ...extra } as Env;
  const call = async (method: string, path: string, body?: BodyInit, type = 'application/json') => {
    const res = (await handleAdmin(
      new Request(`${ORIGIN}${path}`, { method, headers: { authorization: `Basic ${btoa('Asli:pw')}`, ...(method !== 'GET' ? { origin: ORIGIN, 'content-type': type } : {}) }, body }),
      env,
    ))!;
    return { status: res.status, res, body: (res.headers.get('content-type') ?? '').includes('json') ? ((await res.json()) as Record<string, any>) : null };
  };
  return { env, call };
}

/** A PNG header that says it is w x h. */
function png(w: number, h: number): Uint8Array {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const v = new DataView(b.buffer);
  v.setUint32(16, w);
  v.setUint32(20, h);
  return b;
}
/** A JPEG with one APP0 segment, then SOF0 saying w x h. */
function jpg(w: number, h: number): Uint8Array {
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 0, 0, 0]);
}

test('the seed matches plans/product-options.json and the Etsy chart file', () => {
  const opts = JSON.parse(readFileSync(new URL('../../../plans/product-options.json', import.meta.url), 'utf8')) as { backgrounds: { id: string; pattern: string; color: string }[] };
  expect(Object.fromEntries(opts.backgrounds.map((b) => [b.id, [b.pattern, b.color]]))).toEqual(SEED);
  const chart = JSON.parse(readFileSync(new URL('../../../assets/etsy-color-chart/chart-to-background.json', import.meta.url), 'utf8')) as { number: number; backgroundId: string | null }[];
  expect(Object.fromEntries(chart.filter((c) => c.backgroundId).map((c) => [c.number, c.backgroundId]))).toEqual(Object.fromEntries(Object.entries(ETSY_CHART)));
});

test('the live list has every background once, grouped by pattern with solids last, and passes its check', () => {
  const doc = livePatterns();
  const ids = doc.patterns.flatMap((p) => p.colours.map((c) => c.id));
  expect(ids.sort()).toEqual(BACKGROUNDS.map((b) => b.id).sort());
  expect(doc.patterns.find((p) => p.key === 'stripes')!.colours).toHaveLength(9);
  expect(doc.patterns.at(-1)!.key).toBe('solid');
  expect(checkPatterns(doc)).toEqual([]);
});

test('the check names a missing file, a duplicate colour, a bad text colour and a reused Etsy number', () => {
  const doc = livePatterns();
  const stripes = doc.patterns.find((p) => p.key === 'stripes')!;
  stripes.colours.push({ id: 'mint-stripes', name: 'Mint', file: null, textColor: '#2b333f', inStore: true, etsyChart: null });
  stripes.colours.push({ id: 'sage-2', name: 'sage', file: 'patterns/sage-2-abc.png', textColor: 'blue', inStore: true, etsyChart: 1 });
  const errors = checkPatterns(doc);
  expect(errors).toContain('Mint Stripes needs its pattern file.');
  expect(errors).toContain('Stripes has two colours called sage.');
  expect(errors).toContain('sage Stripes needs a text colour like #2b333f.');
  expect(errors.some((e) => /both say Etsy chart number 1/.test(e))).toBe(true);
});

test('patternsFrom keeps only known fields and defaults a missing inStore to true', () => {
  const doc = patternsFrom({ patterns: [{ key: 'dots', name: ' Dots ', extra: 1, colours: [{ id: 'red-dots', name: 'Red', textColor: '#FFFFFF', file: 'patterns/red-dots-1.png', hack: true }] }] });
  expect(doc).toEqual({ patterns: [{ key: 'dots', name: 'Dots', colours: [{ id: 'red-dots', name: 'Red', file: 'patterns/red-dots-1.png', textColor: '#ffffff', inStore: true, etsyChart: null }] }] });
});

test('imageSize reads PNG and JPEG sizes and refuses other files', () => {
  expect(imageSize(png(2550, 3300))).toEqual({ type: 'png', width: 2550, height: 3300 });
  expect(imageSize(jpg(2550, 3300))).toEqual({ type: 'jpg', width: 2550, height: 3300 });
  expect(imageSize(new TextEncoder().encode('GIF89a and so on, long enough'))).toBeNull();
});

test('GET /api/admin/patterns serves the live list until a draft is saved; Undo goes back to it', async () => {
  const { call } = setup();
  const first = await call('GET', '/api/admin/patterns');
  expect(first.status).toBe(200);
  expect(first.body!.draft).toBe(false);
  expect(first.body!.uploads).toBe(false);
  const doc = first.body!.doc;
  doc.patterns[0].colours[0].inStore = false;
  const saved = await call('PUT', '/api/admin/patterns', JSON.stringify(doc));
  expect(saved.status).toBe(200);
  const again = await call('GET', '/api/admin/patterns');
  expect(again.body!.draft).toBe(true);
  expect(again.body!.doc.patterns[0].colours[0].inStore).toBe(false);
  const catalog = await call('GET', '/api/admin/catalog');
  expect(catalog.body!.changes.map((c: { kind: string }) => c.kind)).toContain('patterns');
  expect((await call('DELETE', '/api/admin/drafts/patterns/all')).status).toBe(200);
  expect((await call('GET', '/api/admin/patterns')).body!.draft).toBe(false);
});

test('PUT /api/admin/patterns refuses a list that fails its check', async () => {
  const { call } = setup();
  const doc = livePatterns();
  doc.patterns.push({ key: 'dots', name: 'Dots', colours: [{ id: 'red-dots', name: 'Red', file: null, textColor: '#2b333f', inStore: true, etsyChart: null }] });
  const res = await call('PUT', '/api/admin/patterns', JSON.stringify(doc));
  expect(res.status).toBe(422);
  expect(res.body!.details).toContain('Red Dots needs its pattern file.');
});

test('a pattern file upload checks the size, stores it in R2 and serves it back to the admin', async () => {
  const { call } = setup({ PATTERN_FILES: fakeR2() });
  expect((await call('POST', '/api/admin/pattern-files/red-dots', png(1000, 1000), 'image/png')).body!.error).toMatch(/1000 × 1000 pixels/);
  expect((await call('POST', '/api/admin/pattern-files/red-dots', new TextEncoder().encode('not an image at all, honestly'), 'image/png')).status).toBe(415);
  const ok = await call('POST', '/api/admin/pattern-files/red-dots', png(SHEET.width, SHEET.height), 'image/png');
  expect(ok.status).toBe(200);
  expect(ok.body!.file).toMatch(/^patterns\/red-dots-[a-f0-9]{8}\.png$/);
  const back = await call('GET', `/api/admin/pattern-files/${ok.body!.file}`);
  expect(back.status).toBe(200);
  expect(back.res.headers.get('content-type')).toBe('image/png');
  // With the file uploaded, the new colour passes.
  const doc = livePatterns();
  doc.patterns.push({ key: 'dots', name: 'Dots', colours: [{ id: 'red-dots', name: 'Red', file: ok.body!.file, textColor: '#2b333f', inStore: true, etsyChart: null }] });
  expect((await call('PUT', '/api/admin/patterns', JSON.stringify(doc))).status).toBe(200);
});

test('without the R2 binding an upload says storage is not set up', async () => {
  const { call } = setup();
  const res = await call('POST', '/api/admin/pattern-files/red-dots', png(SHEET.width, SHEET.height), 'image/png');
  expect(res.status).toBe(503);
  expect(res.body!.error).toMatch(/isn’t set up/);
});

test('an upload from another site is refused', async () => {
  const { env } = setup({ PATTERN_FILES: fakeR2() });
  const res = (await handleAdmin(
    new Request(`${ORIGIN}/api/admin/pattern-files/red-dots`, { method: 'POST', headers: { authorization: `Basic ${btoa('Asli:pw')}`, origin: 'https://evil.test' }, body: png(SHEET.width, SHEET.height) }),
    env,
  ))!;
  expect(res.status).toBe(403);
});

test('Patterns & colours answers 404 where its flag is off', async () => {
  const { call } = setup({ BUTTERLU_ENV: 'production', PATTERN_FILES: fakeR2() });
  expect((await call('GET', '/api/admin/patterns')).status).toBe(404);
  expect((await call('POST', '/api/admin/pattern-files/red-dots', png(SHEET.width, SHEET.height), 'image/png')).status).toBe(404);
});

test('imageSize skips 0xFF fill bytes between JPEG segments', () => {
  const b = jpg(2550, 3300);
  const filled = new Uint8Array([...b.slice(0, 8), 0xff, 0xff, ...b.slice(8)]);
  expect(imageSize(filled)).toEqual({ type: 'jpg', width: 2550, height: 3300 });
});

test('wrangler.jsonc binds PATTERN_FILES on stage under a single top-level r2_buckets key', () => {
  const config = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  // A second top-level key would silently replace the first, dropping a bucket.
  expect(config.match(/^ {2}"r2_buckets"/gm)?.length).toBe(1);
  expect(config).toMatch(/"binding": "PATTERN_FILES", "bucket_name": "butterlu-patterns-stage"/);
});
