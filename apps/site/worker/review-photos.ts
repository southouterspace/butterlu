// /review-photos/{full|card}/<id>.webp: customer review photos (id = 16 hex, no marketplace ids), in
// the REVIEW_PHOTOS R2 bucket (scripts/upload-review-photos.mjs). full is at most 1600 px,
// card a 480 px square. Keys are immutable, so they cache for a year.
//
// PUT on the same path stores a photo, with `Authorization: Bearer <REVIEW_PHOTOS_UPLOAD_KEY>`.
// The upload script uses it because the session's API token can't write R2. Without the
// secret set, PUT is a 404. Remove the secret after an upload run, so previews of the
// stage Worker (which share its secrets) can't write.
import type { Env } from './env';

const PATH = /^\/review-photos\/(full|card)\/([0-9a-f]{16})\.webp$/;

export async function serveReviewPhoto(request: Request, env: Env): Promise<Response> {
  const m = PATH.exec(new URL(request.url).pathname);
  if (!m || !env.REVIEW_PHOTOS) return new Response('not found', { status: 404 });
  const key = `${m[1]}/${m[2]}.webp`;
  const inm = request.headers.get('If-None-Match');
  const bodyless = request.method === 'HEAD' || !!inm;
  const obj = bodyless ? await env.REVIEW_PHOTOS.head(key) : await env.REVIEW_PHOTOS.get(key);
  if (!obj) return new Response('not found', { status: 404 });
  const headers = new Headers({
    'Content-Type': 'image/webp',
    'Cache-Control': 'public, max-age=31536000, immutable',
    ETag: obj.httpEtag,
    'Content-Length': String(obj.size),
  });
  const tags = (inm ?? '').split(',').map((t) => t.trim().replace(/^W\//, ''));
  if (inm && (inm.trim() === '*' || tags.includes(obj.httpEtag))) return new Response(null, { status: 304, headers });
  if (request.method === 'HEAD') return new Response(null, { headers });
  // An If-None-Match that didn't match: fetch the body now.
  const full = bodyless ? await env.REVIEW_PHOTOS.get(key) : obj;
  if (!full) return new Response('not found', { status: 404 });
  return new Response((full as R2ObjectBody).body, { headers });
}

async function sameSecret(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([a, b].map((v) => crypto.subtle.digest('SHA-256', enc.encode(v))));
  const [p, q] = [new Uint8Array(x), new Uint8Array(y)];
  let diff = 0;
  for (let i = 0; i < p.length; i++) diff |= p[i] ^ q[i];
  return diff === 0;
}

export async function putReviewPhoto(request: Request, env: Env): Promise<Response> {
  const m = PATH.exec(new URL(request.url).pathname);
  const secret = env.REVIEW_PHOTOS_UPLOAD_KEY;
  if (!m || !env.REVIEW_PHOTOS || !secret) return new Response('not found', { status: 404 });
  const auth = request.headers.get('Authorization') ?? '';
  if (!auth.startsWith('Bearer ') || !(await sameSecret(auth.slice(7), secret))) return new Response('forbidden', { status: 403 });
  if (request.headers.get('Content-Type') !== 'image/webp') return new Response('webp only', { status: 415 });
  if (Number(request.headers.get('Content-Length') ?? 0) > 5_000_000) return new Response('bad size', { status: 413 });
  // Keys are served as immutable, so a stored photo is never replaced.
  if (await env.REVIEW_PHOTOS.head(`${m[1]}/${m[2]}.webp`)) return new Response('exists', { status: 409 });
  const body = await request.arrayBuffer();
  if (!body.byteLength || body.byteLength > 5_000_000) return new Response('bad size', { status: 413 });
  await env.REVIEW_PHOTOS.put(`${m[1]}/${m[2]}.webp`, body, { httpMetadata: { contentType: 'image/webp' } });
  return new Response(null, { status: 204 });
}
