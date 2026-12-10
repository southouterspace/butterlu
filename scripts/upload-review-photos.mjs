// Resize the Etsy review photos for the web and upload them to the R2 bucket the site
// reads at /review-photos/* (apps/site/worker/review-photos.ts). Rerun at any time:
// objects already in the bucket are skipped.
//
//   node scripts/upload-review-photos.mjs <dir of originals>
//
// The originals are <transactionId>.jpg, as `scripts/etsy-export-reviews.mjs --photos`
// writes them. Each becomes full/<id>.webp (at most 1600 px) and card/<id>.webp (480 px
// square), where <id> is the first 16 hex of sha256(transactionId): the site shows no
// Etsy ids. Needs CLOUDFLARE_API_TOKEN with Workers R2 Storage Write on the Butterlu account.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const ACCOUNT = '5fa9365455451e1db238dedb838fc9ff';
const BUCKET = 'butterlu-review-photos';
const SIZES = {
  full: (s) => s.resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).webp({ quality: 75 }),
  card: (s) => s.resize({ width: 480, height: 480, fit: 'cover' }).webp({ quality: 70 }),
};

const dir = process.argv[2];
const { CLOUDFLARE_API_TOKEN } = process.env;
if (!dir || !CLOUDFLARE_API_TOKEN) {
  console.error('usage: CLOUDFLARE_API_TOKEN=... node scripts/upload-review-photos.mjs <dir>');
  process.exit(1);
}
const sharp = createRequire(new URL('../apps/site/package.json', import.meta.url))('sharp');
const api = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/r2/buckets/${BUCKET}`;
const auth = { Authorization: `Bearer ${CLOUDFLARE_API_TOKEN}` };

async function call(path, init = {}) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(api + path, { ...init, headers: { ...auth, ...init.headers } });
    if (res.ok) return res;
    if ((res.status === 429 || res.status >= 500) && attempt < 4) {
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
      continue;
    }
    throw new Error(`${init.method ?? 'GET'} ${path} -> ${res.status} ${await res.text()}`);
  }
}

const existing = new Set();
for (let cursor = ''; ; ) {
  const page = await (await call(`/objects?per_page=1000${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`)).json();
  for (const o of page.result) existing.add(o.key);
  cursor = page.result_info?.cursor;
  if (!page.result_info?.is_truncated || !cursor) break;
}

export const photoId = (transactionId) => createHash('sha256').update(String(transactionId)).digest('hex').slice(0, 16);
const ids = readdirSync(dir).filter((f) => /^\d+\.jpg$/.test(f)).map((f) => f.slice(0, -4));
let put = 0, skipped = 0, halted = false;
const failed = [];
for (let i = 0; i < ids.length; i += 6) {
  await Promise.all(
    ids.slice(i, i + 6).map(async (id) => {
      const src = readFileSync(join(dir, `${id}.jpg`));
      for (const [size, fn] of Object.entries(SIZES)) {
        const key = `${size}/${photoId(id)}.webp`;
        if (existing.has(key)) {
          skipped++;
          continue;
        }
        try {
          const body = await fn(sharp(src).rotate()).toBuffer();
          await call(`/objects/${key}`, { method: 'PUT', body, headers: { 'Content-Type': 'image/webp' } });
          put++;
        } catch (e) {
          failed.push(`${key}: ${e.message}`);
        }
      }
    }),
  );
  if (failed.length > (put + failed.length) * 0.1 && failed.length >= 3) {
    halted = true; // circuit breaker: over 10% of attempted uploads failed (CLAUDE.md §3.1)
    break;
  }
}
console.log(`review photos: ${ids.length} originals, ${put} uploaded, ${skipped} already there, ${failed.length} failed`);
if (halted) console.log('stopped early: too many failures');
if (failed.length) {
  console.log(failed.slice(0, 10).join('\n'));
  process.exitCode = 1;
}
