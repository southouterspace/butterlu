// Builds the reviews the product pages show, from the review exports in
// assets/etsy-reviews/ (README there). Outputs are generated and gitignored:
//   src/catalog/reviews.gen.json   summaries and the first reviews of each page, for the build
//   public/reviews/<key>.json      every shown review of a page, fetched when a shopper
//                                  filters, sorts or asks for more
// A page's reviews are the ones written about the listings its cluster grew from
// (plans/clusters.json), never another design's. The plain frame page shows every frame
// review (key "frame"); reviews of other products (brag boards, coasters) and of listings
// no cluster knows are shown nowhere.
//
// Rules (CLAUDE.md §3.5, docs/06, site copy rules): the original date is kept; only a first
// name is shown; no marketplace ids, links or names reach the output, and a review whose
// text names the marketplace is left out (lint-dist fails the build on one). Every rating
// counts in the stars; only reviews with English text are listed.
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const siteDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoDir = resolve(siteDir, '../..');
const srcDir = join(repoDir, 'assets/etsy-reviews');
const outJson = join(siteDir, 'src/catalog/reviews.gen.json');
const outDir = join(siteDir, 'public/reviews');

// Flag `reviews` (src/lib/flags.ts) off for this build: the summaries are still written
// (src/catalog/reviews.ts imports them) but no review file reaches public/, so the
// environment ships none. Mirrors flag() in flags.ts, which plain Node can't import.
function reviewsFlagOn() {
  const env = ['preview', 'stage', 'production'].includes(process.env.BUTTERLU_ENV) ? process.env.BUTTERLU_ENV : 'local';
  const overrides = (process.env.BUTTERLU_FLAGS ?? '').split(',').map((x) => x.trim());
  if (overrides.includes('-reviews')) return false;
  if (overrides.includes('reviews')) return true;
  const src = readFileSync(join(siteDir, 'src/lib/flags.ts'), 'utf8');
  const envs = /^\s*reviews: \[([^\]]*)\]/m.exec(src);
  if (!envs) throw new Error('prepare-reviews: no `reviews` flag in src/lib/flags.ts');
  return envs[1].includes(`'${env}'`);
}
const ON = reviewsFlagOn();

const FEATURED = 6;
const STRIP_PHOTOS = 10;
/** Topic chips: a label and what in a review's text counts as mentioning it. */
const TOPICS = [
  ['quality', 'Quality', /\b(quality|well[- ]made|sturdy|craftsmanship|beautifully made)\b/i],
  ['gift', 'Gift', /\bgift(s|ed)?\b/i],
  ['tears', 'Happy Tears', /\b(cried|cry|crying|tears|teared|emotional)\b/i],
  ['packaging', 'Packaging', /\b(packag(ed|ing)|wrapped|bubble wrap)\b/i],
  ['shipping', 'Fast Shipping', /\b(fast|quick(ly)?|speedy|prompt(ly)?|on time|ahead of schedule|early)\b/i],
  ['personalization', 'Personalization', /\b(personaliz\w*|customiz\w*|spelled|spelling|font)\b/i],
  ['colors', 'Colors', /\bcolou?rs?\b/i],
  ['service', 'Customer Service', /\b(communicat\w*|responsive|customer service|answered|helpful)\b/i],
];
const MARKETPLACE = /\betsy\b/i;

const decode = (s) =>
  s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&');
const norm = (s) => decode(s).toLowerCase().replace(/\s+/g, ' ').trim();
const clean = (s) => decode(s).replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/[ \t]+/g, ' ').trim();

/** A first name, or null for a username: "Patti" -> Patti, "Mary Jones" -> Mary, "laderr" -> null. */
function firstName(raw) {
  const first = String(raw ?? '').trim().split(/\s+/)[0] ?? '';
  return /^[A-Z][a-z'’-]{1,19}$/.test(first) ? first : null;
}

const api = JSON.parse(readFileSync(join(srcDir, 'api-reviews.json'), 'utf8')).rows;
const download = readdirSync(srcDir)
  .filter((f) => /^reviews-\d+\.json$/.test(f))
  .flatMap((f) => JSON.parse(readFileSync(join(srcDir, f), 'utf8')));

// Names and shop-local dates are only in Asli's download; join on rating + text, nearest date.
const byText = new Map();
for (const d of download) {
  if (!d.message.trim()) continue;
  const [m, day, y] = d.date_reviewed.split('/');
  const key = `${d.star_rating}|${norm(d.message)}`;
  if (!byText.has(key)) byText.set(key, []);
  byText.get(key).push({ name: d.reviewer, date: `${y}-${m}-${day}` });
}
const dayDiff = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;

const clusters = JSON.parse(readFileSync(join(repoDir, 'plans/clusters.json'), 'utf8')).rows;
const pageKeyOf = new Map();
for (const c of clusters) for (const m of c.members) pageKeyOf.set(m.etsyListingId, c.pageKey);

const all = [];
const seen = new Set();
for (const r of api) {
  const text = clean(r.review ?? '');
  const date = r.createdAt.slice(0, 10);
  const dupKey = `${r.rating}|${norm(text)}|${date}`;
  // One review per item of a multi-item order repeats the same words; show it once.
  const repeat = text && seen.has(dupKey);
  seen.add(dupKey);
  const match = text ? (byText.get(`${r.rating}|${norm(r.review)}`) ?? []).filter((c) => dayDiff(c.date, date) <= 2).sort((a, b) => dayDiff(a.date, date) - dayDiff(b.date, date))[0] : null;
  all.push({
    pageKey: pageKeyOf.get(r.listingId) ?? null,
    rating: r.rating,
    date: match?.date ?? date,
    name: firstName(match?.name),
    text,
    photo: r.photoId ?? null,
    listed: !!text && !repeat && r.language === 'en' && !MARKETPLACE.test(text),
  });
}

// Featured order: photos, then fuller and newer words, nudged by rating. Shoppers can sort
// by lowest rating or filter by stars, and the bars count every rating.
const score = (r) => r.rating * 1.5 + (r.photo ? 3 : 0) + Math.min(r.text.length, 360) / 120 + (Date.parse(r.date) - Date.parse('2014-01-01')) / (365 * 864e5) / 3;
const topicsOf = (text) => TOPICS.filter(([, , re]) => re.test(text)).map(([id]) => id);
const slim = (r) => {
  const k = topicsOf(r.text);
  return { n: r.name, r: r.rating, d: r.date, t: r.text, ...(r.photo ? { p: r.photo } : {}), ...(k.length ? { k } : {}) };
};

function summarize(rows) {
  const histogram = [0, 0, 0, 0, 0];
  for (const r of rows) histogram[r.rating - 1]++;
  const count = rows.length;
  const average = count ? rows.reduce((s, r) => s + r.rating, 0) / count : 0;
  const listed = rows.filter((r) => r.listed).sort((a, b) => score(b) - score(a));
  const listedHistogram = [0, 0, 0, 0, 0];
  for (const r of listed) listedHistogram[r.rating - 1]++;
  const topics = TOPICS.map(([id, label, re]) => ({ id, label, count: listed.filter((r) => re.test(r.text)).length }))
    .filter((t) => t.count >= 3)
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);
  const photos = listed.filter((r) => r.photo);
  return {
    summary: {
      count,
      average: Math.round(average * 100) / 100,
      histogram,
      listed: listed.length,
      listedHistogram,
      photos: photos.length,
      topics,
      since: rows.reduce((m, r) => (r.date < m ? r.date : m), '9999').slice(0, 4),
      featured: listed.slice(0, FEATURED).map(slim),
      strip: photos.slice(0, STRIP_PHOTOS).map(slim),
    },
    listed,
  };
}

const keyFile = (pageKey) => pageKey.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const out = { generatedFrom: 'assets/etsy-reviews', pages: {} };
rmSync(outDir, { recursive: true, force: true });
if (ON) mkdirSync(outDir, { recursive: true });
// Only the clusters a product page builds (src/catalog/products.ts) get a file.
const used = new Set([...readFileSync(join(siteDir, 'src/catalog/products.ts'), 'utf8').matchAll(/pageKey: '([^']+)'/g)].map((m) => m[1]));
const frames = all.filter((r) => r.pageKey?.startsWith('frame/'));
const groups = new Map([['frame', frames]]);
for (const r of frames) if (used.has(r.pageKey)) (groups.get(r.pageKey) ?? groups.set(r.pageKey, []).get(r.pageKey)).push(r);
for (const [key, rows] of groups) {
  const { summary, listed } = summarize(rows);
  const file = keyFile(key);
  out.pages[key] = { ...summary, file: `/reviews/${file}.json` };
  if (ON) writeFileSync(join(outDir, `${file}.json`), JSON.stringify(listed.map(slim)));
}
writeFileSync(outJson, JSON.stringify(out));
const named = all.filter((r) => r.listed && r.name).length;
const listedAll = all.filter((r) => r.listed).length;
console.log(`prepare-reviews: ${all.length} reviews, ${frames.length} of frames, ${listedAll} listable (${named} named), ${groups.size - 1} design pages + all frames${ON ? '' : ', flag off: no public files'}`);
