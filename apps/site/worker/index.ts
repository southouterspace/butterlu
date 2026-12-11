import { handleAdmin } from './admin';
import { checkKey, createCheckout } from './checkout';
import type { Env } from './env';
import { handleEvent } from './events';
import { serveMedia } from './media';
import { putReviewPhoto, serveReviewPhoto } from './review-photos';
import { promoteSeasons, seasonDay } from './seasons';
import { handleWebhook } from './webhook';

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;
    const method = request.method;
    if (pathname === '/api/health') return Response.json({ ok: true });
    if (pathname === '/api/e' && method === 'POST') return handleEvent(request, env);
    if (pathname === '/api/checkout' && method === 'POST') return createCheckout(request, env);
    if (pathname === '/api/checkout/status' && method === 'GET') {
      const key = checkKey(env);
      return Response.json(key.ok ? { enabled: true, mode: key.mode } : { enabled: false, reason: key.error });
    }
    if (pathname === '/api/stripe/webhook' && method === 'POST') return handleWebhook(request, env);
    if (pathname.startsWith('/media/') && (method === 'GET' || method === 'HEAD')) return serveMedia(request, env);
    if (pathname.startsWith('/review-photos/') && (method === 'GET' || method === 'HEAD')) return serveReviewPhoto(request, env);
    if (pathname.startsWith('/review-photos/') && method === 'PUT') return putReviewPhoto(request, env);
    const admin = await handleAdmin(request, env);
    if (admin) return admin;
    if (pathname.startsWith('/api/')) return Response.json({ error: 'not found' }, { status: 404 });
    // Pages run here first only so a holiday can be promoted in its season (seasons.ts).
    if (method !== 'GET') return env.ASSETS.fetch(request);
    // A 304 would keep whatever season the browser saw last, so always fetch the page whole.
    const headers = new Headers(request.headers);
    headers.delete('if-none-match');
    headers.delete('if-modified-since');
    return promoteSeasons(await env.ASSETS.fetch(new Request(request, { headers })), seasonDay(url, env));
  },
} satisfies ExportedHandler<Env>;
