// Reviews for product pages, read from src/catalog/reviews.gen.json, which
// scripts/prepare-reviews.mjs builds before every build (bun run assets).
import data from './reviews.gen.json';
import { isFrame, type Product } from './products';

/** One review as the page and public/reviews/<key>.json carry it. */
export interface Review {
  /** First name, or null when the reviewer left only a username. */
  n: string | null;
  /** Stars, 1 to 5. */
  r: number;
  /** Date written, YYYY-MM-DD. */
  d: string;
  t: string;
  /** Photo id: /review-photos/{card|full}/<p>.webp. */
  p?: string;
  /** Topic ids the words mention (ReviewSummary.topics). */
  k?: string[];
}

export interface ReviewTopic {
  id: string;
  label: string;
  count: number;
}

export interface ReviewSummary {
  /** Every rating, with or without words. */
  count: number;
  average: number;
  /** Counts for 1 to 5 stars. */
  histogram: number[];
  /** Reviews with words that can be listed. */
  listed: number;
  /** Listed reviews for 1 to 5 stars: a star filter with none is disabled. */
  listedHistogram: number[];
  photos: number;
  topics: ReviewTopic[];
  /** Year of the first review. */
  since: string;
  featured: Review[];
  /** The first photos, for the strip over the list. */
  strip: Review[];
  /** Every listed review, fetched on demand. */
  file: string;
}

const pages = (data as unknown as { pages: Record<string, ReviewSummary> }).pages;

/** The reviews a product page shows: its own cluster's, or every frame's on the plain frame. */
export function reviewsFor(product: Product): ReviewSummary | null {
  const s = isFrame(product) ? pages.frame : pages[product.pageKey];
  return s && s.count > 0 ? s : null;
}

export const photoSrc = (id: string, size: 'card' | 'full') => `/review-photos/${size}/${id}.webp`;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "2024-05-03" -> "May 3, 2024", without time zones moving the day. */
export function reviewDate(d: string): string {
  const [y, m, day] = d.split('-').map(Number);
  return `${MONTHS[m! - 1]} ${day}, ${y}`;
}

export const formatAverage = (a: number) => (Math.round(a * 10) / 10).toFixed(1);
