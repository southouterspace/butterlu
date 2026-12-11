// Read-only export of every ButterLu Etsy review from the Etsy API, and optionally a
// download of every full-size review photo. Rerun at any time.
//
//   node scripts/etsy-export-reviews.mjs                  # writes assets/etsy-reviews/api-reviews.json
//   node scripts/etsy-export-reviews.mjs --photos <dir>   # also downloads photos into <dir>
//
// Needs ETSY_KEYSTRING and ETSY_SHARED_SECRET (x-api-key only, no OAuth). Photos come from
// the image_url_fullxfull the API returns, on i.etsystatic.com. No etsy.com page fetches
// (API Terms §9). buyer_user_id is dropped: nothing here needs it. Photo downloads skip
// files that already exist, so an interrupted run resumes.
import { createHash } from 'node:crypto';
import { mkdir, rename, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const SHOP_ID = 5874472;
const API = 'https://openapi.etsy.com/v3/application';
const OUT = new URL('../assets/etsy-reviews/api-reviews.json', import.meta.url);

const { ETSY_KEYSTRING, ETSY_SHARED_SECRET } = process.env;
if (!ETSY_KEYSTRING || !ETSY_SHARED_SECRET) {
  console.error('ETSY_KEYSTRING and ETSY_SHARED_SECRET must be set.');
  process.exit(1);
}
const headers = { 'x-api-key': `${ETSY_KEYSTRING}:${ETSY_SHARED_SECRET}` };
const photoDir = process.argv.includes('--photos') ? process.argv[process.argv.indexOf('--photos') + 1] : null;

async function fetchRetry(url, init) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, init);
    if (res.ok) return res;
    if ((res.status === 429 || res.status >= 500) && attempt < 4) {
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
      continue;
    }
    throw new Error(`GET ${url} -> ${res.status}`);
  }
}

const iso = (unix) => (unix ? new Date(unix * 1000).toISOString() : null);
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) =>
  (s ?? '').replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) =>
    e[0] === '#' ? String.fromCodePoint(parseInt(e.slice(e[1] === 'x' ? 2 : 1), e[1] === 'x' ? 16 : 10)) : ENTITIES[e] ?? m,
  );

// Keyless (x-api-key only) requests may not use offset > 0, so page backwards by
// max_created, which is inclusive. Dedupe by transaction id; if a page brings nothing new
// (100+ reviews in one second), step the cursor back a second.
const rows = [];
const seen = new Set();
let total = null;
for (let maxCreated = null; ; ) {
  const q = `limit=100${maxCreated ? `&max_created=${maxCreated}` : ''}`;
  const page = await (await fetchRetry(`${API}/shops/${SHOP_ID}/reviews?${q}`, { headers })).json();
  total ??= page.count;
  if (!page.results.length) break;
  let fresh = 0;
  for (const r of page.results) {
    if (seen.has(r.transaction_id)) continue;
    seen.add(r.transaction_id), fresh++;
    const photoUrl = r.image_url_fullxfull || null;
    rows.push({
      transactionId: r.transaction_id,
      listingId: r.listing_id,
      rating: r.rating,
      review: decode(r.review),
      language: r.language,
      createdAt: iso(r.create_timestamp),
      photoUrl,
      photoFile: photoUrl ? `${r.transaction_id}.jpg` : null,
      // Key on the site: /review-photos/{full|card}/<photoId>.webp (scripts/upload-review-photos.mjs).
      photoId: photoUrl ? createHash('sha256').update(String(r.transaction_id)).digest('hex').slice(0, 16) : null,
    });
  }
  const oldest = Math.min(...page.results.map((r) => r.create_timestamp));
  maxCreated = fresh ? oldest : oldest - 1;
  if (page.results.length < 100 && !fresh) break;
}
if (rows.length !== total) console.warn(`warning: API count ${total}, exported ${rows.length}`);

const out = {
  source: `Etsy API GET /shops/${SHOP_ID}/reviews`,
  generatedAt: new Date().toISOString(),
  count: rows.length,
  withPhoto: rows.filter((r) => r.photoUrl).length,
  rows,
};
await writeFile(OUT, JSON.stringify(out, null, 1) + '\n');
console.log(`reviews ${out.count}, with photo ${out.withPhoto}`);

if (photoDir) {
  await mkdir(photoDir, { recursive: true });
  let got = 0, skipped = 0, bytes = 0, failed = [];
  const todo = rows.filter((r) => r.photoUrl);
  for (let i = 0; i < todo.length; i += 8) {
    await Promise.all(
      todo.slice(i, i + 8).map(async (r) => {
        const file = join(photoDir, r.photoFile);
        if (await stat(file).catch(() => null)) return skipped++;
        try {
          const buf = Buffer.from(await (await fetchRetry(r.photoUrl)).arrayBuffer());
          await writeFile(`${file}.part`, buf);
          await rename(`${file}.part`, file); // a killed run leaves no half file to skip
          got++, (bytes += buf.length);
        } catch (e) {
          failed.push(r.transactionId);
        }
      }),
    );
  }
  console.log(`photos downloaded ${got}, already there ${skipped}, failed ${failed.length}, ${(bytes / 1e6).toFixed(1)} MB`);
  if (failed.length) console.log('failed transactionIds', failed.join(','));
}
