// When a holiday occasion is promoted (Justin, 2026-12-11: "market occasions within an
// appropriate time frame"). Each holiday has a yearly date rule, a number of days before
// it that the site starts promoting it, and an order-by cutoff from Asli's lead time.
// While today is inside that window the announcement bar names the holiday and its
// order-by date, and its home card moves to the front (worker/seasons.ts does this per
// request, so a season starts and ends without a rebuild).
//
// Plain TypeScript with no Astro or Worker imports: the build, the Worker and the admin
// all read it. Dates are calendar days with no time zone; the Worker decides what
// "today" is in the studio's zone (America/Chicago).

/** A holiday's date each year: a fixed day (Christmas) or the nth weekday of a month (Mother's Day). */
export type SeasonRule =
  | { kind: 'fixed'; month: number; day: number }
  /** nth 1 to 4, or -1 for the last. weekday 0 is Sunday. */
  | { kind: 'weekday'; month: number; weekday: number; nth: number };

export interface Season {
  rule: SeasonRule;
  /** Calendar days before the holiday the promotion starts. */
  startDays: number;
  /** Business days before the holiday that are the last day to order for delivery in time. */
  orderByDays: number;
}

/**
 * Asli's lead time: made in 3 to 5 business days, then 2 to 7 business days in the mail
 * (src/catalog/copy.json). The slowest case is 12 business days, so that's the default
 * cutoff: an order on the cutoff day still arrives in time.
 */
export const DEFAULT_ORDER_BY_DAYS = 12;

/** Sensible defaults for the holidays the site knows, by occasion key. */
export const DEFAULT_SEASONS: Record<string, Season> = {
  // Gift shopping starts around Nov 1, ahead of Black Friday.
  christmas: { rule: { kind: 'fixed', month: 12, day: 25 }, startDays: 54, orderByDays: DEFAULT_ORDER_BY_DAYS },
  // Second Sunday of May (US). Five weeks ahead gives about two weeks before the cutoff.
  'mothers-day': { rule: { kind: 'weekday', month: 5, weekday: 0, nth: 2 }, startDays: 35, orderByDays: DEFAULT_ORDER_BY_DAYS },
  // Third Sunday of June (US).
  'fathers-day': { rule: { kind: 'weekday', month: 6, weekday: 0, nth: 3 }, startDays: 35, orderByDays: DEFAULT_ORDER_BY_DAYS },
};

/** A calendar day as YYYY-MM-DD. */
export type Day = string;

const pad = (n: number) => String(n).padStart(2, '0');
const toDay = (d: Date): Day => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const fromDay = (s: Day): Date => new Date(`${s}T00:00:00Z`);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);

export const isDay = (s: unknown): s is Day => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && toDay(fromDay(s)) === s;

/** The holiday's date in a given year, or undefined when the rule names no such day. */
export function holidayIn(rule: SeasonRule, year: number): Day | undefined {
  if (rule.kind === 'fixed') {
    const d = new Date(Date.UTC(year, rule.month - 1, rule.day));
    return d.getUTCMonth() === rule.month - 1 ? toDay(d) : undefined;
  }
  if (rule.nth === -1) {
    const last = new Date(Date.UTC(year, rule.month, 0));
    return toDay(addDays(last, -((last.getUTCDay() - rule.weekday + 7) % 7)));
  }
  const first = new Date(Date.UTC(year, rule.month - 1, 1));
  const d = addDays(first, ((rule.weekday - first.getUTCDay() + 7) % 7) + (rule.nth - 1) * 7);
  return d.getUTCMonth() === rule.month - 1 ? toDay(d) : undefined;
}

/** The day `n` business days (Monday to Friday) before `day`. */
export function businessDaysBefore(day: Day, n: number): Day {
  let d = fromDay(day);
  let left = n;
  while (left > 0) {
    d = addDays(d, -1);
    const w = d.getUTCDay();
    if (w !== 0 && w !== 6) left--;
  }
  return toDay(d);
}

export interface SeasonWindow {
  holiday: Day;
  /** First day it's promoted. */
  start: Day;
  /** Last day to order for delivery in time; the promotion ends after it. */
  orderBy: Day;
}

/** The window for the holiday in a given year. */
export function windowIn(season: Season, year: number): SeasonWindow | undefined {
  const holiday = holidayIn(season.rule, year);
  if (!holiday) return undefined;
  return { holiday, start: toDay(addDays(fromDay(holiday), -season.startDays)), orderBy: businessDaysBefore(holiday, season.orderByDays) };
}

/** The window that holds `today`, if any (a Jan 1 holiday's window can start the year before). */
export function activeWindow(season: Season, today: Day): SeasonWindow | undefined {
  const year = Number(today.slice(0, 4));
  for (const y of [year, year + 1]) {
    const w = windowIn(season, y);
    if (w && w.start <= today && today <= w.orderBy) return w;
  }
  return undefined;
}

/** The next window that hasn't ended by `today` (the current one, or next year's). */
export function nextWindow(season: Season, today: Day): SeasonWindow | undefined {
  const year = Number(today.slice(0, 4));
  for (const y of [year, year + 1, year + 2]) {
    const w = windowIn(season, y);
    if (w && today <= w.orderBy) return w;
  }
  return undefined;
}

/** Today in the studio's time zone (Texas). */
export function studioToday(now = new Date()): Day {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** "May 9" (short) or "Sunday, May 9" (long), for a calendar day. */
export function formatDay(day: Day, long = false): string {
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: long ? 'long' : 'short', day: 'numeric', ...(long ? { weekday: 'long' } : {}) }).format(fromDay(day));
}

/** A season as one attribute value ("w:5:0:2|35|12"), so the built HTML carries it to the Worker. */
export function encodeSeason(s: Season): string {
  const r = s.rule.kind === 'fixed' ? `f:${s.rule.month}:${s.rule.day}` : `w:${s.rule.month}:${s.rule.weekday}:${s.rule.nth}`;
  return `${r}|${s.startDays}|${s.orderByDays}`;
}

const int = (s: string | undefined, lo: number, hi: number) => {
  const n = Number(s);
  return Number.isInteger(n) && n >= lo && n <= hi ? n : undefined;
};

/** A season checked for sense, or undefined. Shared by the decoder and the admin's save. */
export function seasonFrom(raw: unknown): Season | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const r = raw as Record<string, unknown>;
  const rule = (typeof r.rule === 'object' && r.rule !== null ? r.rule : {}) as Record<string, unknown>;
  const month = int(String(rule.month), 1, 12);
  const startDays = int(String(r.startDays), 1, 120);
  const orderByDays = int(String(r.orderByDays), 0, 30);
  if (month === undefined || startDays === undefined || orderByDays === undefined) return undefined;
  let parsed: SeasonRule | undefined;
  if (rule.kind === 'fixed') {
    const day = int(String(rule.day), 1, 31);
    if (day !== undefined && holidayIn({ kind: 'fixed', month, day }, 2028)) parsed = { kind: 'fixed', month, day };
  } else if (rule.kind === 'weekday') {
    const weekday = int(String(rule.weekday), 0, 6);
    const nth = String(rule.nth) === '-1' ? -1 : int(String(rule.nth), 1, 4);
    if (weekday !== undefined && nth !== undefined) parsed = { kind: 'weekday', month, weekday, nth };
  }
  return parsed ? { rule: parsed, startDays, orderByDays } : undefined;
}

export function decodeSeason(s: string): Season | undefined {
  const [rule = '', start, orderBy] = s.split('|');
  const p = rule.split(':');
  const r = p[0] === 'f' ? { kind: 'fixed', month: p[1], day: p[2] } : p[0] === 'w' ? { kind: 'weekday', month: p[1], weekday: p[2], nth: p[3] } : {};
  return seasonFrom({ rule: r, startDays: start, orderByDays: orderBy });
}

const ORDINALS: Record<number, string> = { 1: 'First', 2: 'Second', 3: 'Third', 4: 'Fourth', [-1]: 'Last' };
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const SEASON_WEEKDAYS = WEEKDAYS;
export const SEASON_MONTHS = MONTHS;
export const SEASON_ORDINALS = [1, 2, 3, 4, -1].map((n) => ({ n, label: ORDINALS[n]! }));

/** "Second Sunday of May" or "December 25". */
export function describeRule(rule: SeasonRule): string {
  return rule.kind === 'fixed' ? `${MONTHS[rule.month - 1]} ${rule.day}` : `${ORDINALS[rule.nth]} ${WEEKDAYS[rule.weekday]} of ${MONTHS[rule.month - 1]}`;
}
