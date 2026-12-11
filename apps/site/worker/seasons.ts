// Promotes a holiday in its season (src/catalog/seasons.ts) on the built HTML, per
// request, so a season starts and ends on its own with no rebuild or release.
//
// The build (behind the occasion-seasons flag) marks what can change:
// - `data-season="<encoded>[,<encoded>…]"` on an element: while any of those seasons is on,
//   it gets `data-in-season` (CSS moves it first) and loses `hidden`.
// - `data-season-bar` with `data-season-label` on an announcement link: the first one in
//   season shows, its words written here with the date and order-by day; the rest go.
// - `data-season-note` inside a `data-season` element: filled with "Order by Apr 23".
// - `data-season-default`: the bar's usual words, hidden while a season link shows.
// Pages without marks pass through unchanged.
import { activeWindow, decodeSeason, formatDay, isDay, studioToday, type Day, type SeasonWindow } from '../src/catalog/seasons';

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** lol-html hands attributes back as written in the HTML, entities and all. */
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export const decodeAttr = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) =>
    e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (NAMED[e.toLowerCase()] ?? m),
  );

/** The earliest-ending window among a mark's seasons that holds today. */
function windowFor(attr: string | null, today: Day): SeasonWindow | undefined {
  let best: SeasonWindow | undefined;
  for (const part of (attr ?? '').split(',')) {
    const s = decodeSeason(part.trim());
    const w = s && activeWindow(s, today);
    if (w && (!best || w.orderBy < best.orderBy)) best = w;
  }
  return best;
}

const orderBy = (w: SeasonWindow, today: Day) => (w.orderBy === today ? 'Last day to order' : `Order by ${formatDay(w.orderBy)}`);

/** The bar's words: short on phones, the weekday and "to have it in time" from sm up. */
export function barHtml(label: string, w: SeasonWindow, today: Day): string {
  const long = formatDay(w.holiday, true);
  const day = long.slice(long.indexOf(', ') + 2);
  const weekday = long.slice(0, long.indexOf(', '));
  return `${escape(label)} is <span class="max-sm:hidden">${weekday}, </span>${day} · ${orderBy(w, today)}<span class="max-sm:hidden"> to have it in time</span>`;
}

/** Which day it is for the seasons: the studio's today, or `?on=YYYY-MM-DD` outside production. */
export function seasonDay(url: URL, env: { BUTTERLU_ENV?: string }, now = new Date()): Day {
  const on = url.searchParams.get('on');
  return env.BUTTERLU_ENV !== 'production' && isDay(on) ? on : studioToday(now);
}

export function promoteSeasons(response: Response, today: Day): Response {
  if (!(response.headers.get('content-type') ?? '').includes('text/html')) return response;
  // The words change with the day, not the file: no validators, so a browser never keeps
  // yesterday's season from a 304 (index.ts also drops the request's conditional headers).
  const res = new Response(response.body, response);
  res.headers.delete('etag');
  res.headers.delete('last-modified');
  res.headers.set('cache-control', 'no-cache');
  let barShown = false;
  let card: SeasonWindow | undefined;
  return new HTMLRewriter()
    .on('[data-season-bar]', {
      element(el) {
        const w = barShown ? undefined : windowFor(el.getAttribute('data-season'), today);
        if (!w) return void el.remove();
        barShown = true;
        el.removeAttribute('hidden');
        el.setInnerContent(barHtml(decodeAttr(el.getAttribute('data-season-label') ?? ''), w, today), { html: true });
      },
    })
    .on('[data-season-default]', {
      element(el) {
        if (barShown) el.setAttribute('hidden', '');
      },
    })
    .on('[data-season]:not([data-season-bar])', {
      element(el) {
        card = windowFor(el.getAttribute('data-season'), today);
        if (!card) return;
        el.setAttribute('data-in-season', '');
        el.removeAttribute('hidden');
      },
    })
    .on('[data-season-note]', {
      element(el) {
        if (!card) return void el.remove();
        el.removeAttribute('hidden');
        el.setInnerContent(orderBy(card, today));
      },
    })
    .transform(res);
}
