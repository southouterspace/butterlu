// The frame as one product with options (Justin, 2026-12-10): a shape, a pattern and a
// colour of that pattern. The shape doesn't depend on the other two. Each colour has its own
// print sheet (2550 x 3300 px), because colours of one pattern don't share geometry: Sage
// stripes has about 10 bands and Navy about 20.
//
// The store admin edits this list (Patterns & colours, flag "pattern-variants"). It saves as a
// draft over the list below, like every other catalog edit. Plain TypeScript, no Astro
// imports: the admin Worker, the admin page and the build all read it.
import { BACKGROUNDS } from '@butterlu/frame';

/** One colour of a pattern. */
export interface ColourDoc {
  /** Stays the same for the colour's life; a built-in sheet's id is its background id. */
  id: string;
  /** The colour's own name, like "Sage". The store shows "Sage Stripes". */
  name: string;
  /**
   * The print sheet. null is the built-in sheet of the same id (assets/background-images).
   * Otherwise the key of a file uploaded to the pattern files bucket (R2).
   */
  file: string | null;
  /** The colour the words print in on this sheet, as #rrggbb. */
  textColor: string;
  /** Shoppers can pick it. A hidden colour stays here, out of the store. */
  inStore: boolean;
  /** The number on Etsy's colour chart, so Etsy orders map to it. null when it has none. */
  etsyChart: number | null;
}

export interface PatternDoc {
  /** Stays the same; a slug like "stripes". */
  key: string;
  name: string;
  colours: ColourDoc[];
}

export interface PatternsDoc {
  patterns: PatternDoc[];
}

/** The print sheet's size in pixels, the same for every colour. */
export const SHEET = { width: 2550, height: 3300 } as const;
export const MAX_SHEET_BYTES = 25 * 1024 * 1024;
export const PATTERN_LIMITS = { patterns: 40, colours: 80, name: 40 } as const;

const PATTERN_NAMES: Record<string, string> = {
  stripes: 'Stripes',
  checkers: 'Checkers',
  toile: 'Toile',
  bows: 'Bows',
  shiplap: 'Shiplap',
  'wood-plank': 'Wood plank',
  wood: 'Wood',
  linen: 'Linen',
  solid: 'Solid',
};

/** Background id → [pattern, colour name], from plans/product-options.json (a unit test keeps them equal). */
export const SEED: Record<string, [string, string]> = {
  'maroon-bows': ['bows', 'Maroon'],
  'blue-toile': ['toile', 'Blue'],
  'sage-stripes': ['stripes', 'Sage'],
  'blush-stripes': ['stripes', 'Blush'],
  'blush-checkers': ['checkers', 'Blush'],
  'sage-checkers': ['checkers', 'Sage'],
  'blue-checkers': ['checkers', 'Blue'],
  'gray-stripes': ['stripes', 'Gray'],
  'gray-checkers': ['checkers', 'Gray'],
  'maroon-checkers': ['checkers', 'Maroon'],
  'yellow-checkers': ['checkers', 'Yellow'],
  'pink-checkers': ['checkers', 'Pink'],
  'pink-stripes': ['stripes', 'Pink'],
  'yellow-stripes': ['stripes', 'Yellow'],
  'light-blue-stripes': ['stripes', 'Light Blue'],
  'navy-stripes': ['stripes', 'Navy'],
  'maroon-stripes': ['stripes', 'Maroon'],
  'olive-green-stripes': ['stripes', 'Olive Green'],
  'yellow-toile': ['toile', 'Yellow'],
  'green-toile': ['toile', 'Green'],
  'pink-toile': ['toile', 'Pink'],
  'blue-bows': ['bows', 'Blue'],
  'white-linen': ['linen', 'White'],
  'gray-shiplap': ['shiplap', 'Gray'],
  'white-shiplap': ['shiplap', 'White'],
  'brown-wood-plank': ['wood-plank', 'Brown'],
  'whitewashed-wood': ['wood', 'Whitewashed'],
  'distressed-white': ['solid', 'Distressed White'],
  black: ['solid', 'Black'],
  charcoal: ['solid', 'Charcoal'],
  gray: ['solid', 'Gray'],
  'dark-brown': ['solid', 'Dark Brown'],
  'light-brown': ['solid', 'Light Brown'],
  'light-purple': ['solid', 'Light Purple'],
  'dark-blue-navy': ['solid', 'Dark Blue / Navy'],
  'light-blue': ['solid', 'Light Blue'],
  teal: ['solid', 'Teal'],
  green: ['solid', 'Green'],
  'lime-green': ['solid', 'Lime Green'],
  yellow: ['solid', 'Yellow'],
  orange: ['solid', 'Orange'],
  pink: ['solid', 'Pink'],
  'pink-coral': ['solid', 'Pink Coral'],
  red: ['solid', 'Red'],
};

/** Etsy chart number → background id, from assets/etsy-color-chart/chart-to-background.json (strong matches). */
export const ETSY_CHART: Record<number, string> = {
  1: 'red', 2: 'pink-coral', 3: 'pink', 7: 'orange', 9: 'yellow', 10: 'lime-green', 12: 'green', 13: 'teal', 15: 'light-blue', 17: 'dark-blue-navy',
  18: 'light-purple', 19: 'light-brown', 21: 'dark-brown', 22: 'gray', 24: 'charcoal', 25: 'black', 29: 'distressed-white', 31: 'whitewashed-wood',
  37: 'brown-wood-plank', 39: 'white-shiplap', 41: 'gray-shiplap',
};

/** What the site has today: the 44 built-in sheets, grouped by pattern, solids last. */
export function livePatterns(): PatternsDoc {
  const chart = new Map(Object.entries(ETSY_CHART).map(([n, id]) => [id, Number(n)]));
  const patterns: PatternDoc[] = [];
  for (const b of BACKGROUNDS) {
    const [key, colour] = SEED[b.id] ?? ['solid', b.name];
    let p = patterns.find((x) => x.key === key);
    if (!p) patterns.push((p = { key, name: PATTERN_NAMES[key] ?? key, colours: [] }));
    p.colours.push({ id: b.id, name: colour, file: null, textColor: b.defaultTextColor, inStore: true, etsyChart: chart.get(b.id) ?? null });
  }
  return { patterns: [...patterns.filter((p) => p.key !== 'solid'), ...patterns.filter((p) => p.key === 'solid')] };
}

/** "Sage Stripes"; a solid colour is just its name. */
export function colourLabel(p: Pick<PatternDoc, 'key' | 'name'>, c: Pick<ColourDoc, 'name'>): string {
  return p.key === 'solid' ? c.name : `${c.name} ${p.name}`;
}

export const slugifyKey = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 55)
    .replace(/^-+|-+$/g, '');

const KEY = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const HEX = /^#[0-9a-f]{6}$/;
/** An uploaded sheet's key: patterns/<colour id>-<random>.<ext>. */
export const FILE_KEY = /^patterns\/[a-z0-9-]{1,90}\.(png|jpg)$/;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Builds a clean PatternsDoc from a request body. Unknown fields are dropped. */
export function patternsFrom(raw: unknown): PatternsDoc {
  const list = isRecord(raw) && Array.isArray(raw.patterns) ? raw.patterns : [];
  return {
    patterns: list
      .filter(isRecord)
      .slice(0, PATTERN_LIMITS.patterns)
      .map((p) => ({
        key: text(p.key, 60),
        name: text(p.name, PATTERN_LIMITS.name),
        colours: (Array.isArray(p.colours) ? p.colours : [])
          .filter(isRecord)
          .slice(0, PATTERN_LIMITS.colours)
          .map((c) => ({
            id: text(c.id, 80),
            name: text(c.name, PATTERN_LIMITS.name),
            file: typeof c.file === 'string' && c.file ? c.file : null,
            textColor: typeof c.textColor === 'string' ? c.textColor.toLowerCase() : '',
            inStore: c.inStore !== false,
            etsyChart: typeof c.etsyChart === 'number' && Number.isInteger(c.etsyChart) ? c.etsyChart : null,
          })),
      })),
  };
}

/** What's wrong with the list, in words for the person editing it. Empty when it can be saved. */
export function checkPatterns(doc: PatternsDoc): string[] {
  const errors: string[] = [];
  const builtIn = new Set<string>(BACKGROUNDS.map((b) => b.id));
  const keys = new Set<string>();
  const ids = new Set<string>();
  const charts = new Map<number, string>();
  for (const p of doc.patterns) {
    const pn = p.name || p.key || 'A pattern';
    if (!p.name) errors.push('Give every pattern a name.');
    if (!KEY.test(p.key)) errors.push(`${pn} needs a web address name of lowercase letters, numbers and dashes.`);
    else if (keys.has(p.key)) errors.push(`There are two patterns called ${pn}.`);
    keys.add(p.key);
    const names = new Set<string>();
    for (const c of p.colours) {
      const label = c.name ? colourLabel(p, c) : `A colour of ${pn}`;
      if (!c.name) errors.push(`Give every colour of ${pn} a name.`);
      else if (names.has(c.name.toLowerCase())) errors.push(`${pn} has two colours called ${c.name}.`);
      names.add(c.name.toLowerCase());
      if (!KEY.test(c.id)) errors.push(`${label} has a broken id.`);
      else if (ids.has(c.id)) errors.push(`${label} uses an id another colour has.`);
      ids.add(c.id);
      if (!HEX.test(c.textColor)) errors.push(`${label} needs a text colour like #2b333f.`);
      if (c.file === null && !builtIn.has(c.id)) errors.push(`${label} needs its pattern file.`);
      if (c.file !== null && !FILE_KEY.test(c.file)) errors.push(`${label} has a broken file name.`);
      if (c.etsyChart !== null) {
        if (c.etsyChart < 1 || c.etsyChart > 99) errors.push(`${label}: Etsy chart numbers go from 1 to 99.`);
        const other = charts.get(c.etsyChart);
        if (other) errors.push(`${label} and ${other} both say Etsy chart number ${c.etsyChart}.`);
        charts.set(c.etsyChart, label);
      }
    }
  }
  return errors;
}

/** Width and height of a PNG or JPEG from its first bytes, or null when it is neither. */
export function imageSize(bytes: Uint8Array): { type: 'png' | 'jpg'; width: number; height: number } | null {
  const b = bytes;
  if (b.length >= 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    return { type: 'png', width: v.getUint32(16), height: v.getUint32(20) };
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      // Any number of 0xFF fill bytes may come before a marker.
      if (b[i + 1] === 0xff) {
        i++;
        continue;
      }
      const marker = b[i + 1]!;
      const len = (b[i + 2]! << 8) | b[i + 3]!;
      // SOF0..SOF15, except DHT (C4), JPG (C8) and DAC (CC), carry the frame size.
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { type: 'jpg', height: (b[i + 5]! << 8) | b[i + 6]!, width: (b[i + 7]! << 8) | b[i + 8]! };
      }
      i += 2 + len;
    }
  }
  return null;
}
