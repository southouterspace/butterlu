import { expect, test } from 'bun:test';
import { activeWindow, businessDaysBefore, decodeSeason, DEFAULT_SEASONS, encodeSeason, holidayIn, nextWindow, seasonFrom, studioToday, windowIn } from '../src/catalog/seasons';
import { liveCatalog } from '../src/catalog/doc';
import { taxonomyFrom } from './catalog-admin';
import { promoteSeasons, seasonDay } from './seasons';

const mothers = DEFAULT_SEASONS['mothers-day']!;
const fathers = DEFAULT_SEASONS['fathers-day']!;
const christmas = DEFAULT_SEASONS.christmas!;

test('holiday dates follow their rules', () => {
  expect(holidayIn(mothers.rule, 2027)).toBe('2027-05-09');
  expect(holidayIn(mothers.rule, 2026)).toBe('2026-05-10');
  expect(holidayIn(fathers.rule, 2027)).toBe('2027-06-20');
  expect(holidayIn(christmas.rule, 2026)).toBe('2026-12-25');
  // Memorial Day: last Monday of May.
  expect(holidayIn({ kind: 'weekday', month: 5, weekday: 1, nth: -1 }, 2027)).toBe('2027-05-31');
  expect(holidayIn({ kind: 'fixed', month: 2, day: 30 }, 2027)).toBeUndefined();
});

test('order-by skips weekends', () => {
  // 12 business days before Friday Dec 25 2026 is Wednesday Dec 9.
  expect(businessDaysBefore('2026-12-25', 12)).toBe('2026-12-09');
  expect(businessDaysBefore('2027-05-09', 12)).toBe('2027-04-22');
  expect(businessDaysBefore('2027-05-10', 1)).toBe('2027-05-07');
});

test('a window starts its start days ahead and ends on the order-by day', () => {
  expect(windowIn(mothers, 2027)).toEqual({ holiday: '2027-05-09', start: '2027-04-04', orderBy: '2027-04-22' });
  expect(windowIn(christmas, 2026)).toEqual({ holiday: '2026-12-25', start: '2026-11-01', orderBy: '2026-12-09' });
  expect(activeWindow(mothers, '2027-04-03')).toBeUndefined();
  expect(activeWindow(mothers, '2027-04-04')?.holiday).toBe('2027-05-09');
  expect(activeWindow(mothers, '2027-04-22')?.holiday).toBe('2027-05-09');
  expect(activeWindow(mothers, '2027-04-23')).toBeUndefined();
  expect(nextWindow(christmas, '2026-12-11')?.holiday).toBe('2027-12-25');
  // A New Year's window starts the year before.
  expect(activeWindow({ rule: { kind: 'fixed', month: 1, day: 1 }, startDays: 30, orderByDays: 5 }, '2026-12-10')?.holiday).toBe('2027-01-01');
});

test('a season survives the trip through the built HTML', () => {
  for (const s of [mothers, fathers, christmas]) expect(decodeSeason(encodeSeason(s))).toEqual(s);
  expect(decodeSeason('w:5:0:9|35|12')).toBeUndefined();
  expect(decodeSeason('nonsense')).toBeUndefined();
  expect(seasonFrom({ rule: { kind: 'fixed', month: 2, day: 30 }, startDays: 10, orderByDays: 5 })).toBeUndefined();
});

test('the studio day is Texas time', () => {
  // 03:00 UTC on Dec 11 is still Dec 10 in Chicago.
  expect(studioToday(new Date('2026-12-11T03:00:00Z'))).toBe('2026-12-10');
  const url = new URL('https://x.test/?on=2027-04-20');
  expect(seasonDay(url, {})).toBe('2027-04-20');
  expect(seasonDay(url, { BUTTERLU_ENV: 'production' }, new Date('2026-12-11T18:00:00Z'))).toBe('2026-12-11');
  expect(seasonDay(new URL('https://x.test/?on=2027-02-30'), {}, new Date('2026-12-11T18:00:00Z'))).toBe('2026-12-11');
});

const page = () => `<!doctype html><html><body><header><p>
<a hidden data-season-bar data-season="${encodeSeason(christmas)}" data-season-label="Christmas" href="/c">Christmas</a>
<a hidden data-season-bar data-season="${encodeSeason(mothers)}" data-season-label="Mother’s Day" href="/m">Mother’s Day</a>
<span data-season-default>Free shipping</span></p></header>
<ul data-season="${encodeSeason(christmas)},${encodeSeason(mothers)}" id="holidays">
<li data-season="${encodeSeason(christmas)}" id="xmas"><a>Christmas<span hidden data-season-note></span></a></li>
<li data-season="${encodeSeason(mothers)}" id="mom"><a>Mother’s Day<span hidden data-season-note></span></a></li>
</ul></body></html>`;
const run = (day: string) => promoteSeasons(new Response(page(), { headers: { 'content-type': 'text/html; charset=utf-8' } }), day).text();

test('in season, the bar names the holiday and its card moves first', async () => {
  const html = await run('2027-04-20');
  expect(html).not.toContain('href="/c"');
  expect(html).toContain('<a data-season-bar');
  expect(html).toContain('Mother’s Day is <span class="max-sm:hidden">Sunday, </span>May 9 · Order by Apr 22');
  expect(html).toContain('<span data-season-default hidden="">');
  expect(html).toMatch(/id="holidays" data-in-season/);
  expect(html).toMatch(/id="mom" data-in-season/);
  expect(html).not.toMatch(/id="xmas" data-in-season/);
  expect(html).toContain('<span data-season-note>Order by Apr 22</span>');
  expect((html.match(/data-season-note/g) ?? []).length).toBe(1);
});

test('on the order-by day it says so', async () => {
  expect(await run('2027-04-22')).toContain('Last day to order');
});

test('out of season, the page reads as before', async () => {
  const html = await run('2026-12-11');
  expect(html).not.toContain('data-season-bar');
  expect(html).not.toContain('data-in-season');
  expect(html).not.toContain('data-season-note');
  expect(html).toContain('<span data-season-default>Free shipping</span>');
});

test('pages that are not HTML pass through untouched', async () => {
  const res = new Response('x', { headers: { 'content-type': 'image/jpeg' } });
  expect(promoteSeasons(res, '2027-04-20')).toBe(res);
});

test('the admin keeps a season, a switched-off one, and drops nonsense', () => {
  const live = liveCatalog().taxonomy;
  expect(live.occasions.find((o) => o.key === 'mothers-day')?.season).toEqual(mothers);
  const raw = {
    groups: [],
    occasions: [
      { key: 'mothers-day', label: 'Mother’s Day', season: { rule: { kind: 'weekday', month: 5, weekday: 0, nth: 2 }, startDays: 21, orderByDays: 10 } },
      { key: 'christmas', label: 'Christmas', season: null },
      { key: 'fathers-day', label: 'Father’s Day', season: { rule: { kind: 'fixed', month: 2, day: 31 }, startDays: 21, orderByDays: 10 } },
    ],
  };
  const t = taxonomyFrom(raw);
  expect(t.occasions[0]!.season).toEqual({ rule: { kind: 'weekday', month: 5, weekday: 0, nth: 2 }, startDays: 21, orderByDays: 10 });
  expect(t.occasions[1]!.season).toBeNull();
  expect('season' in t.occasions[2]!).toBe(false);
});

test('in season pages carry no validators, and labels are not escaped twice', async () => {
  const html = `<p><a hidden data-season-bar data-season="${encodeSeason(mothers)}" data-season-label="Mom &amp; Nana&#39;s Day" href="/m">x</a></p>`;
  const res = promoteSeasons(new Response(html, { headers: { 'content-type': 'text/html', etag: '"abc"', 'last-modified': 'Mon, 01 Jan 2024 00:00:00 GMT', 'cache-control': 'public, max-age=0, must-revalidate' } }), '2027-04-20');
  expect(res.headers.get('etag')).toBeNull();
  expect(res.headers.get('last-modified')).toBeNull();
  expect(res.headers.get('cache-control')).toBe('no-cache');
  expect(await res.text()).toContain('>Mom &#38; Nana&#39;s Day is ');
});
