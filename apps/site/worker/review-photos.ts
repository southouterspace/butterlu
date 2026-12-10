// /review-photos/{full|card}/<id>.webp: customer review photos (id = 16 hex, no marketplace ids), in
// the REVIEW_PHOTOS R2 bucket (scripts/upload-review-photos.mjs). full is at most 1600 px,
// card a 480 px square. Keys are immutable, so they cache for a year.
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
