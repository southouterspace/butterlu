import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { flag } from '../src/lib/flags';

// Customer reviews on product pages (flag `reviews`, components/reviews/Reviews.astro).
const ON = flag('reviews');
const PRODUCT = '/products/personalized-grandma-frame';

test('a product page shows its reviews: stars by the price, the summary, filters and more', async ({ app, browser, screen }) => {
  await app.open(PRODUCT);
  if (!ON) {
    expect(await browser.evaluate(() => document.querySelectorAll('#reviews, [data-review-link]').length)).toBe(0);
    return;
  }
  // The rating by the price jumps to the section.
  await expect(screen.getByRole('link', /out of 5 ·/)).toHaveAttribute('href', '#reviews');
  const section = screen.getByRole('region', 'Customer Reviews');
  await expect(section.getByRole('img', /out of 5 stars/)).toBeVisible();
  await expect(section.getByText(/^Showing 6 of /)).toBeVisible();

  // Show more loads the rest of the page's reviews.
  await section.getByRole('button', 'Show More Reviews').click();
  await expect(section.getByText(/^Showing 16 of /)).toBeVisible();

  // A star bar filters; Clear Filters puts every review back.
  await section.getByRole('button', /^1 star:/).click();
  await expect(section.getByText(/matching review/)).toBeVisible();
  expect(await browser.evaluate(() => [...document.querySelectorAll('#reviews [data-review-list] [data-rating-text]')].every((e) => e.textContent === '1 out of 5 stars'))).toBe(true);
  await section.getByRole('button', 'Clear Filters').click();
  await expect(section.getByText(/^Showing 10 of /)).toBeVisible();

  // With Photos keeps only reviews that have one.
  await section.getByRole('button', 'With Photos').click();
  expect(await browser.evaluate(() => [...document.querySelectorAll('#reviews [data-review-list] [data-review]')].every((li) => !li.querySelector<HTMLElement>('[data-photo-btn]')!.hidden))).toBe(true);
});

test('customer photos open in a viewer that steps through them', async ({ app, browser, screen }) => {
  if (!ON) return;
  await app.open(PRODUCT);
  const section = screen.getByRole('region', 'Customer Reviews');
  await section.getByRole('button', /^Photo 1 of /).click();
  const viewer = screen.getByRole('dialog', 'Customer photo');
  await expect(viewer).toBeVisible();
  await expect(viewer.getByText(/^1 of \d+$/)).toBeVisible();
  await viewer.getByRole('button', 'Next photo').click();
  await expect(viewer.getByText(/^2 of \d+$/)).toBeVisible();
  await browser.keyboard.press('Escape');
  await expect(viewer).toBeHidden();
});

test('reviews never name the marketplace they came from', async ({ app, browser }) => {
  if (!ON) return;
  await app.open(PRODUCT);
  const file = await browser.evaluate(() => document.querySelector<HTMLElement>('[data-reviews]')!.dataset.src!);
  const text = await browser.evaluate(async (src) => (await fetch(src)).text(), file);
  expect(/\betsy\b/i.test(text)).toBe(false);
  expect(JSON.parse(text).length).toBeGreaterThan(100);
});
