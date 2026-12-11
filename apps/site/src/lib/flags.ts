// Feature flags (Justin, 2026-12-10: trunk-based, ship to stage behind flags, cut
// releases to production from stage). Flags are read at build time, so a flag that is
// off ships none of its markup or behaviour.
//
// Each flag names the environments it is on in. scripts/deploy.mjs sets BUTTERLU_ENV to
// the environment it builds for (preview, stage, production); a local build or dev
// server is "local". To release a flag, add 'production' to its list (or delete the
// flag and its old branch once it has shipped). BUTTERLU_FLAGS overrides for one build:
// "paper-look" turns a flag on, "-paper-look" turns it off, comma-separated.
//
// Plain TypeScript with no Astro imports: the build, the e2e tests and the Worker can all
// read it.
export type Env = 'local' | 'preview' | 'stage' | 'production';

export const FLAGS = {
  /** The Rifle Paper inspired restyle (taste/riflepaperco): Asli's wordmark, serif type,
   * square corners, the new homepage components. Asli, 2026-12-10. */
  'paper-look': ['local', 'preview', 'stage'],
  /** The store admin in the Shopify admin look (taste/shopify-admin): black shell, one white
   * sheet, 13px type, pill controls. Justin, 2026-12-10. */
  'admin-shopify-look': ['local', 'preview', 'stage'],
  /** Store admin: Patterns & colours, the frame as one product with shape, pattern and colour
   * options (src/catalog/patterns.ts). Justin, 2026-12-10. */
  'pattern-variants': ['local', 'preview', 'stage'],
  /** The paper look's two-row header, as riflepaperco.com's: Shop by Occasion and About on
   * the left, the wordmark centred, Search and Cart on the right, and under them the Who
   * It's For nav with flyouts, Create Your Own last. Needs paper-look. Justin, 2026-12-11. */
  'two-row-header': ['local', 'preview', 'stage'],
  /** Holidays promoted in their season: the announcement bar names the next one and its
   * order-by date, and its home card moves first (src/catalog/seasons.ts, worker/seasons.ts).
   * Justin, 2026-12-11. */
  'occasion-seasons': ['local', 'preview', 'stage'],
  /** Customer reviews and their photos on product pages (src/components/reviews/Reviews.astro): stars
   * under the title, a summary with filters, and a photo gallery. Data from
   * assets/etsy-reviews (scripts/prepare-reviews.mjs). Justin, 2026-12-11. */
  reviews: ['local', 'preview', 'stage'],
} as const satisfies Record<string, readonly Env[]>;
export type Flag = keyof typeof FLAGS;

const read = (name: string): string | undefined => (typeof process === 'undefined' ? undefined : process.env[name]);

export function currentEnv(): Env {
  const e = read('BUTTERLU_ENV');
  return e === 'preview' || e === 'stage' || e === 'production' ? e : 'local';
}

/** Whether a flag is on for this build. */
export function flag(name: Flag, env: Env = currentEnv()): boolean {
  const overrides = (read('BUTTERLU_FLAGS') ?? '').split(',').map((s) => s.trim());
  if (overrides.includes(`-${name}`)) return false;
  if (overrides.includes(name)) return true;
  return (FLAGS[name] as readonly Env[]).includes(env);
}
