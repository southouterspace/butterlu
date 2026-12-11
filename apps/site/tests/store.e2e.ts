import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { designFromMetadata, designToMetadata } from '@butterlu/frame/design';
import { checkCart } from '../worker/checkout';
import { placementsAtBuild } from '../src/lib/layout-build';
import { frameSvg } from '../src/lib/frame-svg';
import { PRODUCTS } from '../src/catalog/products';
import type { FrameSpec } from '@butterlu/frame';
import { DEFAULT_MAX_PT } from '@butterlu/frame';
import { flag } from '../src/lib/flags';

// The environment under test decides the flag, as the build did (scripts/deploy.mjs sets BUTTERLU_ENV).
const PAPER = flag('paper-look');
const TWO_ROW = PAPER && flag('two-row-header');

const PRODUCT = '/products/grandparent-pregnancy-announcement-frame';
const EDITOR = `${PRODUCT}/personalize`;
const NAME = 'Grandparent Pregnancy Announcement Frame';

test('the home page lists frames that link to their pages', async ({ app, screen }) => {
  await app.open('/');
  await expect(screen.getByRole('heading', PAPER ? 'Most Loved Designs' : 'Most loved designs')).toBeVisible();
  await expect(screen.getByRole('link', new RegExp(NAME)).first()).toBeVisible();
});

test('the home page carries the riflepaperco-style components: quick links, product rows and picture tiles', async ({ app, browser, screen }) => {
  if (!PAPER) {
    // Without the paper look the new components stay out of the page and the classic header stays.
    await app.open('/');
    expect(await browser.evaluate(() => document.querySelectorAll('[data-section="tiles"], [data-section="product-row"], [data-section="quick-links"]').length)).toBe(0);
    expect(await browser.evaluate(() => document.documentElement.dataset.look ?? null)).toBe(null);
    return;
  }
  await browser.setViewport({ width: 390, height: 844 });
  await app.open('/');
  expect(await browser.evaluate(() => document.documentElement.dataset.look ?? null)).toBe('paper');
  // The header is Asli's wordmark, linking home.
  await expect(screen.getByRole('link', 'ButterLu home')).toHaveAttribute('href', '/');
  // Quick links and product rows scroll sideways on a phone, with the shadcn scroll fade (Justin's rule).
  await expect(screen.getByRole('navigation', 'Quick links').getByRole('link', 'Grandparents')).toHaveAttribute('href', '/collections/grandparent-frames');
  const rows = () =>
    browser.evaluate(() =>
      [...document.querySelectorAll('[data-section="quick-links"] ul, [data-section="product-row"] ul')].map((ul) => ({
        fade: ul.classList.contains('scroll-fade-x'),
        scrolls: ul.scrollWidth > ul.clientWidth,
      })),
    );
  const phone = await rows();
  expect(phone.length).toBe(3);
  expect(phone.every((r) => r.fade && r.scrolls)).toBe(true);
  // A product row: heading, View all, cards to the product pages.
  const row = screen.getByRole('region', 'For Grandparents');
  await expect(row.getByRole('link', 'View all')).toHaveAttribute('href', '/collections/grandparent-frames');
  await expect(row.getByRole('link', /^Grandpa Christmas Frame/)).toHaveAttribute('href', '/products/grandpa-christmas-frame');
  // Cards end at the price (Justin, 2026-12-10).
  await expect(row.getByText('Personalize every word')).toHaveCount(0);
  // Picture tiles: Asli's four gallery photos, two to a row from md up, one under the other on a phone.
  await expect(screen.getByRole('heading', 'In Their Home')).toBeVisible();
  const tiles = () => browser.evaluate(() => [...document.querySelectorAll('[data-section="tiles"] [data-tile]')].map((el) => Math.round(el.getBoundingClientRect().top)));
  expect(new Set(await tiles()).size).toBe(4);
  await browser.setViewport({ width: 1280, height: 900 });
  expect(new Set(await tiles()).size).toBe(2);
  if (TWO_ROW) return; // The two-row header has its own test below.
  // Desktop header (Justin): the wordmark on the left, the nav centred in the same row, the cart on the right.
  const header = await browser.evaluate(() => {
    const box = (el: Element | null) => el?.getBoundingClientRect() ?? null;
    const logo = box(document.querySelector('header a[aria-label="ButterLu home"]'));
    const nav = box(document.querySelector('header nav[aria-label="Shop"] ul'));
    const cart = box(document.querySelector('header a[href="/cart"]'));
    if (!logo || !nav || !cart) return null;
    return {
      logoLeft: Math.round(logo.left),
      navCentre: Math.round(nav.left + nav.width / 2),
      sameRow: Math.abs(logo.top + logo.height / 2 - (nav.top + nav.height / 2)) < 8 && Math.abs(cart.top + cart.height / 2 - (nav.top + nav.height / 2)) < 8,
      cartRight: Math.round(document.documentElement.clientWidth - cart.right),
      width: document.documentElement.clientWidth,
    };
  });
  expect(header).not.toBe(null);
  expect(header!.sameRow).toBe(true);
  expect(header!.logoLeft).toBeLessThan(80);
  expect(Math.abs(header!.navCentre - header!.width / 2)).toBeLessThan(4);
  expect(header!.cartRight).toBeLessThan(80);
});

test('the home page opens with a hero image, its buttons, and three value props', async ({ app, browser, screen }) => {
  await browser.setViewport({ width: 390, height: 844 });
  await app.open('/');
  await expect(screen.getByRole('heading', 'A Gift They’ll Keep Forever')).toBeVisible();
  await expect(screen.getByRole('link', 'Shop All Frames').first()).toHaveAttribute('href', '/collections/all');
  // The hero's second button starts a blank frame (the header and the blank-frame block below share the label).
  const heroCta = await browser.evaluate(() => {
    const a = document.querySelector<HTMLAnchorElement>('[data-section="hero-image"] a[href$="/personalize"]');
    return a ? [a.textContent?.trim() ?? '', a.getAttribute('href') ?? ''] : null;
  });
  expect(heroCta).toEqual(['Create Your Own', '/products/personalized-picture-frame/personalize']);
  // Value props stack on a phone and sit side by side from md up.
  const tops = () =>
    browser.evaluate(() => [...document.querySelectorAll('[data-section="value-props"] li')].map((el) => Math.round(el.getBoundingClientRect().top)));
  const phone = await tops();
  expect(phone).toHaveLength(3);
  expect(new Set(phone).size).toBe(3);
  await browser.setViewport({ width: 1280, height: 900 });
  expect(new Set(await tops()).size).toBe(1);
  await browser.setViewport({ width: 390, height: 844 });
  // Asli's gallery photos fill the In Their Home tiles everywhere, production included,
  // and the Who it's for and occasion cards carry no line drawings (Justin, 2026-12-07).
  await expect(screen.getByRole('heading', PAPER ? 'In Their Home' : 'In their home')).toBeVisible();
  expect(await browser.evaluate((sel) => document.querySelectorAll(sel).length, PAPER ? '[data-section="tiles"] img' : '[data-home-photos] img')).toBe(4);
  expect(await browser.evaluate(() => document.querySelectorAll('[data-shop-by-card] img').length)).toBe(0);
  // Empty photo slots, the hero's included: placeholders on stage and previews only,
  // never in production, where an empty slot (and a photo row with no photos) isn't shown at all.
  const placeholders = () => browser.evaluate(() => [...document.querySelectorAll('[data-placeholder]')].map((el) => el.getAttribute('aria-hidden')));
  const heroPlaceholder = () => browser.evaluate(() => !!document.querySelector('[data-section="hero-image"] [data-placeholder]'));
  if (process.env.BUTTERLU_PLACEHOLDERS === '1') {
    expect(await heroPlaceholder()).toBe(true);
    expect((await placeholders()).every((a) => a === 'true')).toBe(true);
  } else {
    expect(await placeholders()).toEqual([]);
    await app.open('/products/mimi-picture-frame');
    expect(await placeholders()).toEqual([]);
  }
  // Every design card still adds as shown.
  await app.open('/collections/all');
  await screen.getByRole('button', `Add to Cart: ${NAME}, as shown`).first().click();
  await expect(screen.getByText('Added to your cart', { exact: true })).toBeVisible();
});

test('a category offers its designs, then a blank frame to create your own, and a wording idea fills the frame', async ({ app, browser, screen }) => {
  await app.open('/collections/baby-frames');
  // Title, intro, filter row, then the grid: no heading between the filters and the designs.
  await expect(screen.getByRole('heading', 'Ready-made designs')).toHaveCount(0);
  await expect(screen.getByRole('button', 'Filter')).toBeVisible();
  await expect(screen.getByRole('heading', 'Create your own frame')).toBeVisible();
  await expect(screen.getByRole('link', 'Create Your Own').last()).toHaveAttribute('href', '/products/personalized-picture-frame/personalize');

  await app.open(EDITOR);
  if (PAPER) {
    // The paper look offers the ideas as a dropdown, with no Your Words heading (Justin, 2026-12-10).
    // Screen readers still hear the group's name; nobody sees it.
    expect(await browser.evaluate(() => document.querySelector('[data-form] legend')!.classList.contains('sr-only'))).toBe(true);
    const ideas = screen.getByRole('combobox', 'Wording Ideas');
    const label = await browser.evaluate(() => document.querySelector<HTMLSelectElement>('[data-idea-select]')!.options[1]!.text);
    await ideas.selectOption(label);
    await expect(screen.getByRole('status').getByText('Wording idea added. Edit any line to make it yours.')).toBeVisible();
    expect(await screen.getByRole('textbox', /^Top/).inputValue()).toBe(label.split(' · ')[0]);
  } else {
    await screen.getByRole('button', /Grandparents/).first().click();
    await expect(screen.getByRole('status').getByText('Wording idea added. Edit any line to make it yours.')).toBeVisible();
  }
  await screen.getByRole('button', 'Undo, Bring My Words Back').click();
  await expect(screen.getByRole('status').getByText('Your words are back.')).toBeVisible();
  if (PAPER) expect(await browser.evaluate(() => document.querySelector<HTMLSelectElement>('[data-idea-select]')!.value)).toBe('');
});

test('shoppers can filter designs by who it is for and occasion', async ({ app, screen }) => {
  // A menu link opens a category already filtered to one person.
  await app.open('/collections/grandparent-frames?for=grandpa');
  await expect(screen.getByRole('button', 'Filter, 1 selected')).toBeVisible();
  await expect(screen.getByRole('status').getByText(/^Showing \d+ of \d+ designs$/)).toBeVisible();
  await expect(screen.getByRole('link', /^Grandpa Christmas Frame/)).toBeVisible();
  await expect(screen.getByRole('link', /^Mimi Picture Frame/)).toBeHidden();
  await screen.getByRole('button', 'Filter, 1 selected').click();
  await expect(screen.getByRole('button', /^Grandpa/)).toHaveAttribute('aria-pressed', 'true');
  await screen.getByRole('button', 'Close').click();
  await screen.getByRole('button', 'Clear Filters').click();
  await expect(screen.getByRole('link', /^Mimi Picture Frame/)).toBeVisible();

  // Shop all combines an occasion with who it's for. Shape is not a filter.
  await app.open('/collections/all?occasion=birthday');
  await expect(screen.getByRole('link', /^Godmother Baptism Frame/)).toBeVisible();
  await screen.getByRole('button', 'Filter, 1 selected').click();
  await screen.getByRole('button', /^Aunts & Uncles/).click();
  await expect(screen.getByRole('button', /^Rounded/)).toHaveCount(0);
  await screen.getByRole('button', /^Show \d+ Designs?$/).click();
  await expect(screen.getByRole('link', /^Godmother Baptism Frame/)).toBeHidden();
  await expect(screen.getByRole('link', /^Aunt & Uncle Picture Frame/)).toBeVisible();
});

test('on desktop, filters open in a drawer from the left and the designs come first', async ({ app, browser, screen }) => {
  await app.open('/collections/all');
  // No rows of chips over the grid; one Filter button opens the drawer.
  await expect(screen.getByRole('button', /^Godparents/)).toBeHidden();
  await screen.getByRole('button', 'Filter').click();
  await expect(screen.getByRole('dialog', 'Filter Designs')).toBeVisible();
  // It hugs the left edge and runs the full height, narrower than the page.
  const box = await browser.evaluate(async () => {
    const el = document.querySelector('[data-filter-sheet]')!;
    await Promise.all(el.getAnimations().map((a) => a.finished));
    const r = el.getBoundingClientRect();
    return { left: Math.round(r.left), top: Math.round(r.top), width: r.width, height: Math.round(r.height), vw: innerWidth, vh: innerHeight };
  });
  expect(box.left).toBe(0);
  expect(box.top).toBe(0);
  expect(box.height).toBe(box.vh);
  expect(box.width).toBeLessThan(box.vw / 2);
  // Filtering is live behind the drawer.
  await screen.getByRole('button', /^Godparents/).click();
  await screen.getByRole('button', /^Show \d+ Designs?$/).click();
  await expect(screen.getByRole('dialog', 'Filter Designs')).toBeHidden();
  await expect(screen.getByRole('button', 'Filter, 1 selected')).toBeVisible();
  await expect(screen.getByRole('link', /^Godmother Baptism Frame/)).toBeVisible();
  await expect(screen.getByRole('link', /^Mimi Picture Frame/)).toBeHidden();
  // Close and Escape both shut it.
  await screen.getByRole('button', 'Filter, 1 selected').click();
  await screen.getByRole('button', 'Close').click();
  await expect(screen.getByRole('dialog', 'Filter Designs')).toBeHidden();
  await screen.getByRole('button', 'Filter, 1 selected').click();
  await browser.keyboard.press('Escape');
  await expect(screen.getByRole('dialog', 'Filter Designs')).toBeHidden();
});

test('on a phone, filters open in a sheet and the designs come first', async ({ app, browser, screen }) => {
  await browser.setViewport({ width: 390, height: 844 });
  try {
    await app.open('/collections/all');
    // Chips wait in the sheet; the grid is what shows.
    await expect(screen.getByRole('button', /^Godparents/)).toBeHidden();
    await screen.getByRole('button', 'Filter').click();
    await expect(screen.getByRole('dialog', 'Filter Designs')).toBeVisible();
    await screen.getByRole('button', /^Godparents/).click();
    // Filtering is live behind the sheet; the button says how many are left.
    await expect(screen.getByRole('button', /^Show \d+ Designs?$/)).toBeVisible();
    await screen.getByRole('button', /^Show \d+ Designs?$/).click();
    await expect(screen.getByRole('dialog', 'Filter Designs')).toBeHidden();
    await expect(screen.getByRole('button', 'Filter, 1 selected')).toBeVisible();
    await expect(screen.getByRole('link', /^Godmother Baptism Frame/)).toBeVisible();
    await expect(screen.getByRole('link', /^Mimi Picture Frame/)).toBeHidden();
    // Opening again, the sheet's Clear empties the filters; Escape closes it.
    await screen.getByRole('button', 'Filter, 1 selected').click();
    await screen.getByRole('button', 'Clear').click();
    await expect(screen.getByRole('button', /^Godparents/)).toHaveAttribute('aria-pressed', 'false');
    await browser.keyboard.press('Escape');
    await expect(screen.getByRole('dialog', 'Filter Designs')).toBeHidden();
    await expect(screen.getByRole('link', /^Mimi Picture Frame/)).toBeVisible();
  } finally {
    await browser.setViewport({ width: 1280, height: 800 });
  }
});

test('the customizer previews new words and refuses a frame with none', async ({ app, screen }) => {
  await app.open(EDITOR);
  const top = screen.getByRole('textbox', /^Top/);
  await top.fill('Best Nana Ever');
  await expect(screen.getByText('Best Nana Ever')).toBeVisible();

  // Sides the design leaves empty start folded; each opens with one tap.
  await expect(screen.getByRole('textbox', /^Right/)).toBeHidden();
  await screen.getByRole('button', 'Add Text to the Right Side').click();
  await expect(screen.getByRole('textbox', /^Right/)).toBeFocused();
  await expect(screen.getByRole('button', 'Add Text to the Right Side')).toBeHidden();
  await screen.getByRole('button', 'Add Text to the Left Side').click();
  for (const side of ['Top', 'Right', 'Bottom', 'Left']) await screen.getByRole('textbox', new RegExp(`^${side}`)).fill('');
  if (PAPER) {
    // The paper look keeps Add to Cart live and shows no status line over it (Justin,
    // 2026-12-11); a tap with no words says so under the field and puts the cursor there.
    await screen.getByRole('button', /^Add to Cart/).click();
    await expect(screen.getByText('Add your words to at least one side.')).toBeVisible();
    await expect(top).toBeFocused();
  } else {
    await expect(screen.getByRole('status').getByText('Add words to at least one side.')).toBeVisible();
    await expect(screen.getByRole('button', /^Add to Cart/)).toBeDisabled();
  }

  if (PAPER) {
    // The paper look resets one side from inside its field (Justin, 2026-12-10).
    await expect(screen.getByRole('button', 'Start Over with Our Design')).toHaveCount(0);
    await screen.getByRole('button', 'Reset the Top Words to Our Design').click();
    await expect(top).not.toHaveValue('');
    await expect(top).toBeFocused();
    await expect(screen.getByRole('button', 'Reset the Top Words to Our Design')).toBeHidden();
    await expect(screen.getByRole('button', /^Add to Cart/)).toBeEnabled();
  } else {
    await screen.getByRole('button', 'Start Over with Our Design').click();
    await expect(screen.getByRole('button', /^Add to Cart/)).toBeEnabled();
    // Starting over folds the empty sides away again.
    await expect(screen.getByRole('textbox', /^Right/)).toBeHidden();
    await expect(screen.getByRole('textbox', /^Left/)).toBeHidden();
    await expect(screen.getByRole('button', 'Add Text to the Right Side')).toBeVisible();
  }
});

// Stage runs with or without Stripe test keys, so these read the switch first.
const checkoutOn = async (baseUrl: string | URL | undefined) => (await (await fetch(new URL('/api/checkout/status', baseUrl))).json()) as { enabled: boolean; mode?: string };

test('a designed frame goes in the cart, and checkout says when it is off', async ({ app, screen }) => {
  await app.open(EDITOR);
  await screen.getByRole('textbox', /^Top/).fill('Promoted to Nana');
  await screen.getByRole('button', /^Add to Cart/).click();
  await expect(screen.getByText('Added to your cart.', { exact: false })).toBeVisible();
  // The shopper stays in the editor, one tap from checkout.
  await expect(screen.getByRole('link', 'View Cart & Check Out')).toBeVisible();
  await expect(screen.getByRole('button', /^Add to Cart/)).toBeHidden();

  await app.open('/cart');
  await expect(screen.getByRole('heading', NAME)).toBeVisible();
  await expect(screen.getByText('Top: "Promoted to Nana"', { exact: false })).toBeVisible();
  // With test keys on, a click leaves for Stripe; the API test below covers that path.
  if ((await checkoutOn(app.baseUrl)).enabled) return;
  await screen.getByRole('button', 'Check Out').click();
  await expect(screen.getByText('Checkout is not switched on yet', { exact: false })).toBeVisible();
});

test('the checkout API is off without a Stripe key, and opens test-mode Stripe Checkout with one', async ({ app }) => {
  const status = await checkoutOn(app.baseUrl);
  const post = (body: unknown) =>
    fetch(new URL('/api/checkout', app.baseUrl), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!status.enabled) {
    expect((await post({ items: [] })).status).toBe(503);
    return;
  }
  // Never live from a test run.
  expect(status.mode).toBe('test');
  expect((await post({ items: [] })).status).toBe(400);
  const { products } = (await (await fetch(new URL('/products.json', app.baseUrl))).json()) as { products: { handle: string; preset: unknown }[] };
  const product = products[0]!;
  const res = await post({ fid: 'e2etest0000000002', items: [{ handle: product.handle, quantity: 1, design: product.preset }] });
  expect(res.status).toBe(200);
  const data = (await res.json()) as { url?: string; mode?: string };
  expect(data.mode).toBe('test');
  expect(data.url).toContain('https://checkout.stripe.com/');
});

test('the funnel beacon takes known events and ignores the rest', async ({ app }) => {
  const send = (body: unknown) =>
    // A test user agent, so the report counts this as a bot, not a shopper.
    fetch(new URL('/api/e', app.baseUrl), { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': 'butterlu-e2e-bot' }, body: JSON.stringify(body) });
  expect((await send({ n: 'view', p: 'home', f: 'e2etest0000000001' })).status).toBe(204);
  expect((await send({ n: 'order_paid' })).status).toBe(204);
  expect((await fetch(new URL('/api/e', app.baseUrl), { method: 'POST', body: 'nope' })).status).toBe(400);
});

test('a design set sideways in the admin draws its pattern turned, and the cart line keeps it', async () => {
  const product = PRODUCTS.find((p) => p.handle === 'grandparent-pregnancy-announcement-frame')!;
  const image = (spec: FrameSpec) => frameSvg(spec, placementsAtBuild(spec), { idPrefix: 't' }).match(/<image data-bg-image[^>]*>/)![0];
  const before = product.preset.backgroundFit;
  try {
    product.preset.backgroundFit = undefined;
    expect(image(product.preset)).not.toContain('transform=');
    product.preset.backgroundFit = { scale: 1, x: 0, y: 0, sideways: true };
    expect(image(product.preset)).toMatch(/transform="rotate\(90 [\d.-]+ [\d.-]+\)"/);
    // The shopper never sends a fit; checkout takes the design's own, turned.
    const r = checkCart({ items: [{ handle: product.handle, quantity: 1, design: { ...product.preset, backgroundFit: undefined } }] });
    expect(r.ok && r.lines[0]!.design.backgroundFit).toEqual({ scale: 1, x: 0, y: 0, sideways: true });
  } finally {
    product.preset.backgroundFit = before;
  }
});

test('old URLs redirect to the new pages', async ({ app }) => {
  const res = await fetch(new URL('/products', app.baseUrl), { redirect: 'manual' });
  expect(res.status).toBe(301);
  expect(res.headers.get('location')).toContain('/collections/all');
});

test('the order list is private: no sign-in, no orders', async ({ app }) => {
  const res = await fetch(new URL('/admin/orders', app.baseUrl));
  // 401 asks for the password; 404 means the list isn't switched on here.
  expect([401, 404].includes(res.status)).toBe(true);
  expect((await res.text()).includes('session_id')).toBe(false);
  const post = await fetch(new URL('/admin/orders/cs_test_x', app.baseUrl), { method: 'POST', body: new URLSearchParams({ status: 'shipped' }) });
  expect([401, 404].includes(post.status)).toBe(true);
});

test('the store editor and its API are private too', async ({ app }) => {
  // Encoded spellings must not reach the built page around the Worker's sign-in either.
  for (const path of ['/admin/catalog', '/admin/catalog.html', '/api/admin/catalog', '/%61dmin/catalog', '/admin%2Fcatalog', '/ADMIN/catalog']) {
    const res = await fetch(new URL(path, app.baseUrl));
    expect([401, 404].includes(res.status)).toBe(true);
    expect((await res.text()).includes('Store admin')).toBe(false);
  }
  const put = await fetch(new URL('/api/admin/templates/x', app.baseUrl), { method: 'PUT', body: '{}', headers: { 'content-type': 'application/json' } });
  expect([401, 404].includes(put.status)).toBe(true);
});

test('a ready-made design goes into the cart as shown in one tap', async ({ app, screen }) => {
  await app.open('/collections/grandparent-frames');
  // Every card offers both, even a design that prints example names (owner, 2026-11-11).
  await expect(screen.getByRole('button', 'Add to Cart: Mimi Picture Frame, as shown')).toBeVisible();
  await expect(screen.getByRole('link', 'Personalize: Mimi Picture Frame')).toBeVisible();
  await screen.getByRole('button', 'Add to Cart: Nana Picture Frame, as shown').click();
  // A toast confirms it, with the way to the cart.
  await expect(screen.getByText('Added to your cart', { exact: true })).toBeVisible();
  await expect(screen.getByRole('link', 'View Cart')).toHaveAttribute('href', '/cart');
  // Screen readers hear the message, not the toast's buttons.
  await expect(screen.getByRole('status').getByText('Added to your cart. Nana Picture Frame')).toBeAttached();
  await app.open('/cart');
  await expect(screen.getByRole('heading', 'Nana Picture Frame')).toBeVisible();
  // A line left as designed keeps the cart simple: no shape, background or words list.
  await expect(screen.getByText('Top: "I Love My Nana"', { exact: false })).toBeHidden();
});

test('background size and position are not the shopper\'s to change', async ({ app, screen }) => {
  // They are set per design in the store admin; the editor offers no control for them.
  await app.open(EDITOR);
  await expect(screen.getByRole('button', /^Add to Cart/)).toBeVisible();
  await expect(screen.getByText('Background Size & Position')).toBeHidden();
  await expect(screen.getByRole('slider', 'Size')).toBeHidden();
});

test('the product page sells the design as shown or opens the editor', async ({ app, screen }) => {
  await app.open('/products/nana-picture-frame');
  await screen.getByRole('button', 'Add to Cart').click();
  await expect(screen.getByText('Added to your cart', { exact: true })).toBeVisible();

  // A design with example names says what "as shown" prints.
  await app.open('/products/mimi-picture-frame');
  await expect(screen.getByRole('button', 'Add to Cart')).toBeVisible();
  await expect(screen.getByText('As shown, it prints the example names.')).toBeVisible();
  // Added as shown, the cart line spells out the words and says they are examples.
  await screen.getByRole('button', 'Add to Cart').click();
  await expect(screen.getByText('Added to your cart', { exact: true })).toBeVisible();
  await app.open('/cart');
  await expect(screen.getByText('As shown, it prints the example names.')).toBeVisible();
  await expect(screen.getByRole('link', 'Personalize')).toHaveAttribute('href', '/products/mimi-picture-frame/personalize');
  await app.open('/products/mimi-picture-frame');
  await screen.getByRole('link', 'Personalize').click();
  await expect(screen.getByRole('heading', 'Mimi Picture Frame')).toBeVisible();
  await expect(screen.getByText('Example names: swap in yours.')).toBeVisible();
  await expect(screen.getByRole('textbox', /^Bottom/)).toBeVisible();
});

test('the editor marks example names until they are swapped, and keeps a draft', async ({ app, screen }) => {
  await app.open('/products/mimi-picture-frame/personalize');
  await expect(screen.getByText('Example names: swap in yours.')).toBeVisible();
  await screen.getByRole('textbox', /^Bottom/).fill('Jo and Lee');
  await expect(screen.getByText('Example names: swap in yours.')).toBeHidden();
  // Typing an example name back in is the shopper's own choice: no note.
  await screen.getByRole('textbox', /^Top/).fill('Love, Ava');
  await expect(screen.getByText(/swap in yours/)).toBeHidden();
  await screen.getByRole('textbox', /^Top/).fill('Mimi’s Little Loves');

  // Leaving and coming back finds the words where they were, without a word about it.
  await app.open('/products/mimi-picture-frame/personalize');
  await expect(screen.getByRole('textbox', /^Bottom/)).toHaveValue('Jo and Lee');
  await expect(screen.getByText(/from last time/)).toHaveCount(0);
  if (PAPER) {
    // The top already holds the design's words, so only the bottom offers a reset.
    await expect(screen.getByRole('button', 'Reset the Top Words to Our Design')).toBeHidden();
    await screen.getByRole('button', 'Reset the Bottom Words to Our Design').click();
  } else {
    await screen.getByRole('button', 'Start Over with Our Design').click();
  }
  await app.open('/products/mimi-picture-frame/personalize');
  await expect(screen.getByRole('textbox', /^Bottom/)).toHaveValue('Ava, Noah and Mia');
});

// The options scroll under the editor's sticky preview on a phone. Its bottom edge fades
// into the page only once something is under it, so nothing is cut in half at the edge
// and the page at rest shows no fade over the heading. Desktop has nothing under it.
test('on a phone, the sticky preview fades its bottom edge only once options scroll under it', async ({ app, browser }) => {
  await browser.setViewport({ width: 390, height: 844 });
  const fade = () =>
    browser.evaluate(async () => {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const dock = document.querySelector('.preview-dock')!;
      return parseFloat(getComputedStyle(dock, '::after').height) || 0;
    });
  try {
    await app.open(EDITOR);
    expect(await fade()).toBe(0);
    expect(await browser.evaluate(() => (scrollTo(0, 600), scrollY))).toBe(600);
    expect(await fade()).toBe(32);
    await browser.setViewport({ width: 1280, height: 800 });
    expect(await fade()).toBe(0);
  } finally {
    await browser.setViewport({ width: 1280, height: 800 });
  }
});

// At the end of the options on a phone, the cart bar rides up with the page. It pushes
// the docked preview up and off the screen instead of sliding over it.
test('on a phone, the cart bar pushes the sticky preview off screen instead of covering it', async ({ app, browser }) => {
  await browser.setViewport({ width: 390, height: 844 });
  try {
    await app.open(EDITOR);
    const overlaps = await browser.evaluate(async () => {
      const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const dock = document.querySelector('.preview-dock')!;
      const bar = document.querySelector('[data-add]')!.parentElement!;
      const found: number[] = [];
      const end = document.documentElement.scrollHeight - innerHeight;
      for (let y = 0; y <= end; y += 40) {
        scrollTo(0, y);
        await frame();
        const d = dock.getBoundingClientRect();
        const b = bar.getBoundingClientRect();
        if (d.bottom > 0 && d.bottom > b.top + 1) found.push(y);
      }
      // At the very end too: the page leaves room for the push to finish, so the preview is
      // all the way off the screen there.
      scrollTo(0, document.documentElement.scrollHeight - innerHeight);
      await frame();
      if (dock.getBoundingClientRect().bottom > bar.getBoundingClientRect().top + 1) found.push(-1);
      return { found, endBottom: Math.round(dock.getBoundingClientRect().bottom) };
    });
    expect(overlaps.found).toEqual([]);
    expect(overlaps.endBottom).toBeLessThanOrEqual(1);
  } finally {
    await browser.setViewport({ width: 1280, height: 800 });
  }
});

// The product details (made to order, shipping, size, photo): on a phone two of them wrap,
// and each icon lines up with its item's first line, not the middle of the two.
test('each product detail icon lines up with the first line of its text', async ({ app, browser }) => {
  await browser.setViewport({ width: 390, height: 844 });
  try {
    for (const path of [EDITOR, PRODUCT]) {
      await app.open(path);
      const rows = await browser.evaluate(() =>
        [...document.querySelectorAll('[data-details] li')].map((li) => {
          const line = parseFloat(getComputedStyle(li).lineHeight);
          const box = li.getBoundingClientRect();
          const icon = li.querySelector('svg')!.getBoundingClientRect();
          return { lines: Math.round(box.height / line), offset: Math.round(icon.top + icon.height / 2 - (box.top + line / 2)) };
        }),
      );
      expect(rows.length).toBe(4);
      expect(rows.some((r) => r.lines > 1)).toBe(true);
      for (const r of rows) expect(Math.abs(r.offset)).toBeLessThanOrEqual(1);
    }
  } finally {
    await browser.setViewport({ width: 1280, height: 800 });
  }
});

// Order accuracy: on a phone, each choice in the editor reaches the cart summary and the
// checkout request unchanged, and the server's checks and the order record keep it as is.
test('on a phone, every choice in the editor is what the order prints', async ({ app, browser, screen }) => {
  await browser.setViewport({ width: 390, height: 844 });
  let posted: { items?: { handle: string; quantity: number; design: unknown }[] } | undefined;
  await browser.route(/\/api\/checkout$/, async (route) => {
    posted = JSON.parse(route.request.postData ?? '{}');
    await route.fulfill({ status: 503, json: { error: 'Held by the test: nothing was charged.' } });
  });
  try {
    await app.open(EDITOR);
    await screen.getByRole('textbox', /^Top/).fill('Promoted to Nana & Pop');
    await screen.getByRole('button', 'Add Text to the Right Side').click();
    await screen.getByRole('textbox', /^Right/).fill('Est. 2027');
    await screen.getByRole('textbox', /^Bottom/).fill('See You in June');
    await screen.getByRole('button', 'Add Text to the Left Side').click();
    await screen.getByRole('textbox', /^Left/).fill('Love You Already');
    await expect(screen.getByText('See You in June')).toBeVisible();

    // Shoppers tap the visible label; the radio itself is visually hidden.
    await screen.getByText('Rounded', { exact: true }).click();
    await expect(screen.getByRole('radio', 'Rounded')).toBeChecked();

    // On a phone the backgrounds open in a sheet.
    await screen.getByRole('button', /^Background/).click();
    await expect(screen.getByRole('dialog', 'Background')).toBeVisible();
    // The swatch's radio is visually hidden, so choose it the way a keyboard does.
    await screen.getByRole('radio', 'Blue Toile').press('Space');
    await expect(screen.getByRole('radio', 'Blue Toile')).toBeChecked();
    await screen.getByRole('button', 'Done').click();
    await expect(screen.getByRole('dialog', 'Background')).toBeHidden();

    if (PAPER) {
      // The paper look has no Fonts & Color: each side prints in the design's font, in the
      // colour that suits the background (Justin, 2026-12-10).
      await expect(screen.getByText('Fonts & Color')).toBeHidden();
    } else {
      await screen.getByText('Fonts & Color').click();
      await screen.getByRole('combobox', 'Right Font').selectOption('Montserrat');
      await screen.getByRole('combobox', 'Text Color').selectOption('Navy');
    }

    await screen.getByRole('button', /^Add to Cart/).click();
    await screen.getByRole('link', 'View Cart & Check Out').click();
    await expect(screen.getByRole('heading', NAME)).toBeVisible();
    await expect(
      screen.getByText('Rounded frame · Blue Toile · Top: "Promoted to Nana & Pop" · Right: "Est. 2027" · Bottom: "See You in June" · Left: "Love You Already"'),
    ).toBeVisible();

    await screen.getByRole('button', 'Check Out').click();
    await expect(screen.getByText('Held by the test: nothing was charged.')).toBeVisible();
    const color = PAPER ? {} : { color: '#1f2f4d' };
    const design = {
      shape: 'rounded-rectangle',
      backgroundId: 'blue-toile',
      sides: {
        top: { text: 'Promoted to Nana & Pop', fontId: 'great-vibes', ...color },
        right: { text: 'Est. 2027', fontId: PAPER ? 'playfair-display-bold' : 'montserrat-semibold', ...color },
        bottom: { text: 'See You in June', fontId: 'montserrat-semibold', ...color },
        left: { text: 'Love You Already', fontId: 'playfair-display-bold', ...color },
      },
    };
    expect(posted?.items).toEqual([{ handle: 'grandparent-pregnancy-announcement-frame', quantity: 1, design }]);
    // The checkout Worker accepts it unchanged, and the paid order reads it back the same.
    const checked = checkCart(posted);
    expect(checked).toEqual({ ok: true, lines: [expect.objectContaining({ handle: 'grandparent-pregnancy-announcement-frame', quantity: 1, design })] });
    if (!checked.ok) return;
    expect(designFromMetadata(designToMetadata(checked.lines[0]!.design))).toEqual({ ok: true, spec: design });
  } finally {
    await browser.unroute(/\/api\/checkout$/);
    await browser.setViewport({ width: 1280, height: 800 });
  }
});

// Asli's order-accuracy cases: the same design twice, one changed; a long line; both
// apostrophes. The cart keeps the two apart, the words reach checkout exactly, and the
// preview fits each line at the size the print file uses.
test('two of one design, long lines and apostrophes print as previewed', async ({ app, browser, screen }) => {
  await browser.setViewport({ width: 390, height: 844 });
  const handle = 'mimi-picture-frame';
  let posted: unknown;
  await browser.route(/\/api\/checkout$/, async (route) => {
    posted = JSON.parse(route.request.postData ?? '{}');
    await route.fulfill({ status: 503, json: { error: 'Held by the test: nothing was charged.' } });
  });
  try {
    await app.open(`/products/${handle}`);
    await screen.getByRole('button', 'Add to Cart').click();
    await expect(screen.getByText('Added to your cart', { exact: true })).toBeVisible();

    await app.open(`/products/${handle}/personalize`);
    // Load the frame fonts before typing, so the browser measures with the real faces.
    await browser.evaluate(() =>
      Promise.all(['400 32px "Great Vibes"', '700 32px "Playfair Display"', '600 32px "Montserrat"'].map((f) => document.fonts.load(f))).then(() => true),
    );
    const long = "The O'Sullivan-Fitzgerald Grandkids Love You to the Moon!";
    // Both lines are long enough to be fitted by width, not capped at the largest size.
    const curly = 'Grandma Mimi’s Littlest Loves, Forever and Always';
    await screen.getByRole('textbox', /^Top/).fill(curly);
    await screen.getByRole('textbox', /^Bottom/).fill(long);
    await expect(screen.getByText(long)).toBeVisible();
    const preview = await browser.evaluate(() =>
      [...document.querySelectorAll('[data-preview] text')].map((t) => ({ text: t.textContent ?? '', size: Number(t.getAttribute('font-size')) })),
    );
    await screen.getByRole('button', /^Add to Cart/).click();
    await screen.getByRole('link', 'View Cart & Check Out').click();

    // Two lines of the same design, kept apart; removing the as-shown one leaves ours.
    await expect(screen.getByRole('heading', 'Mimi Picture Frame')).toHaveCount(2);
    await screen.getByRole('button', 'Remove').first().click();
    await expect(screen.getByRole('heading', 'Mimi Picture Frame')).toHaveCount(1);
    await expect(screen.getByText(`Bottom: "${long}"`, { exact: false })).toBeVisible();
    await expect(screen.getByText('As shown, it prints the example names.')).toBeHidden();

    await screen.getByRole('button', 'Check Out').click();
    await expect(screen.getByText('Held by the test: nothing was charged.')).toBeVisible();
    const checked = checkCart(posted);
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    expect(checked.lines).toHaveLength(1);
    const spec = checked.lines[0]!.design;
    expect(spec.sides.top?.text).toBe(curly);
    expect(spec.sides.bottom?.text).toBe(long);

    // The print file fits with fontkit, the preview with the browser: same words, sizes within 4%.
    for (const p of placementsAtBuild(spec)) {
      const shown = preview.find((t) => t.text === p.text);
      expect(shown, `preview shows "${p.text}"`).toBeDefined();
      expect(p.sizePt).toBeLessThan(DEFAULT_MAX_PT);
      const printed = p.sizePt / 72;
      expect(Math.abs(shown!.size - printed) / printed).toBeLessThan(0.04);
    }
  } finally {
    await browser.unroute(/\/api\/checkout$/);
    await browser.setViewport({ width: 1280, height: 800 });
  }
});

// Polish (emilkowalski/skills): what the server sends is what the shopper first sees, so
// nothing jumps when the script runs: the editor's wording ideas and Add Text buttons are
// in the page, and the cart doesn't say "empty" before it has read the cart. Prices
// group thousands, which a cart of ten each on a few lines reaches.
test('nothing jumps on load, and a big cart reads $1,170.00', async ({ app, browser, screen }) => {
  // DOMParser runs no scripts, so this is the page as the server sent it.
  await app.open('/');
  const served = await browser.evaluate(async () => {
    const parse = async (p: string) => new DOMParser().parseFromString(await (await fetch(p)).text(), 'text/html');
    const editor = await parse('/products/grandparent-pregnancy-announcement-frame/personalize');
    const cart = await parse('/cart');
    return {
      ideas: editor.querySelector<HTMLElement>('[data-ideas]')?.hidden ?? null,
      sideAdds: editor.querySelector<HTMLElement>('[data-side-adds]')?.hidden ?? null,
      empty: cart.querySelector<HTMLElement>('[data-empty]')?.hidden ?? null,
    };
  });
  expect(served).toEqual({ ideas: false, sideAdds: false, empty: true });

  await app.open('/collections/grandparent-frames');
  await screen.getByRole('button', 'Add to Cart: Nana Picture Frame, as shown').click();
  await expect(screen.getByText('Added to your cart', { exact: true })).toBeVisible();
  await browser.evaluate(() => {
    const [line] = JSON.parse(localStorage.getItem('butterlu.cart.v1')!);
    const lines = ['nana-picture-frame', 'mimi-picture-frame', 'papa-picture-frame'].map((handle) => ({ ...line, handle, quantity: 10, key: `${handle}|${line.key.split('|')[1]}` }));
    localStorage.setItem('butterlu.cart.v1', JSON.stringify(lines));
    return lines.length;
  });
  await app.open('/cart');
  await expect(screen.getByText('$1,170.00', { exact: true })).toBeVisible();
  await expect(screen.getByText('Your cart is empty.', { exact: false })).toBeHidden();
  expect(await browser.evaluate(() => document.querySelector('[data-cart-count]')!.textContent)).toBe('30');
});

test('in the paper look, the product page and the editor split 8/4 at the header width', async ({ app, browser }) => {
  if (!PAPER) return;
  await browser.setViewport({ width: 1440, height: 900 });
  const handle = PRODUCTS.find((p) => p.collections.length > 0)!.handle;
  try {
    for (const [path, left, right] of [
      [`/products/${handle}`, '.pdp-preview', '[data-shop-actions]'],
      [`/products/${handle}/personalize`, '.preview-dock', '[data-form]'],
    ] as const) {
      await app.open(path);
      const m = await browser.evaluate(
        ([l, r, first]) => {
          const box = (sel: string) => document.querySelector(sel)!.getBoundingClientRect();
          const logo = box(first);
          const cart = box('header a[href="/cart"]');
          const a = box(l);
          const b = box(r);
          const svg = document.querySelector(`${l} svg`)!.getBoundingClientRect();
          return { logoLeft: logo.left, previewLeft: a.left, cartRight: cart.right, detailsRight: b.right, ratio: a.width / b.width, svgHeight: svg.height };
        },
        // The header's left edge: the wordmark, or Shop by Occasion in the two-row header.
        [left, right, TWO_ROW ? 'header button[popovertarget="menu-occasion"]' : 'header a[aria-label="ButterLu home"]'],
      );
      // Edges line up with the header's first item and the cart (the cart link pulls 0.5rem into the gutter).
      expect(Math.abs(m.previewLeft - m.logoLeft)).toBeLessThan(2);
      expect(Math.abs(m.detailsRight - m.cartRight)).toBeLessThan(10);
      expect(m.ratio).toBeGreaterThan(1.9);
      expect(m.ratio).toBeLessThan(2.1);
      // The sticky preview fits the screen, so the words being edited stay in view.
      expect(m.svgHeight).toBeLessThanOrEqual(900 - 96 + 1);
    }
  } finally {
    await browser.setViewport({ width: 1280, height: 800 });
  }
});

test('in the paper look, ButterLu Serif loads once from the site, and nothing calls another host', async ({ app, browser }) => {
  if (!PAPER) return;
  await app.open('/');
  const r = await browser.evaluate(async () => {
    await document.fonts.ready;
    const urls = performance.getEntriesByType('resource').map((e) => e.name);
    return {
      serif: urls.filter((u) => /butterlu-serif\.[^/]*\.woff2$/.test(u)),
      elsewhere: urls.filter((u) => new URL(u).origin !== location.origin),
      loaded: [...document.fonts].some((f) => f.family.replace(/"/g, '') === 'ButterLu Serif' && f.status === 'loaded'),
    };
  });
  expect(r.serif).toHaveLength(1);
  expect(new URL(r.serif[0]!).pathname.startsWith('/_astro/')).toBe(true);
  expect(r.loaded).toBe(true);
  expect(r.elsewhere).toEqual([]);
});

test('on a phone, no page scrolls sideways: nothing sticks out, and the page clips as a guard', async ({ app, browser }) => {
  await browser.setViewport({ width: 320, height: 700 });
  try {
    for (const path of ['/', '/collections/all', EDITOR, PRODUCT, '/cart', '/pages/about']) {
      await app.open(path);
      const r = await browser.evaluate(async () => {
        await document.fonts.ready;
        const W = window.innerWidth;
        // Anything past the screen's edges that no scrolling or clipping box (below body) holds in.
        const out: string[] = [];
        for (const el of document.querySelectorAll<HTMLElement>('body *')) {
          const b = el.getBoundingClientRect();
          // Screen-reader-only text is a clipped 1px box: it never widens the page.
          if (b.width <= 1 || el.matches('.sr-only') || (b.left >= -0.5 && b.right <= W + 0.5)) continue;
          let a = el.parentElement;
          let held = false;
          for (; a && a !== document.body; a = a.parentElement) if (getComputedStyle(a).overflowX !== 'visible') held = true;
          if (!held && getComputedStyle(el).position !== 'fixed') out.push(`${el.tagName}.${String(el.className).slice(0, 60)}`);
        }
        return {
          out,
          guard: [getComputedStyle(document.documentElement).overflowX, getComputedStyle(document.body).overflowX],
          wide: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
      });
      expect({ path, ...r }).toEqual({ path, out: [], guard: ['clip', 'clip'], wide: 0 });
    }
  } finally {
    await browser.setViewport({ width: 1280, height: 800 });
  }
});

test('the unchosen shape reads at 4.5:1 or better on its track', async ({ app, browser }) => {
  await app.open(EDITOR);
  const ratio = await browser.evaluate(() => {
    const label = [...document.querySelectorAll<HTMLLabelElement>('label')].find((l) => l.querySelector('input[name="shape"]:not(:checked)'))!;
    const ctx = document.createElement('canvas').getContext('2d')!;
    const rgb = (c: string) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = '#000';
      ctx.fillStyle = c;
      ctx.fillRect(0, 0, 1, 1);
      return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 4);
    };
    const fg = rgb(getComputedStyle(label).color);
    const bg = rgb(getComputedStyle(label.parentElement!).backgroundColor);
    // Text alpha over its track, then WCAG relative luminance.
    const mix = fg.slice(0, 3).map((v, i) => v * (fg[3]! / 255) + bg[i]! * (1 - fg[3]! / 255));
    const lum = (c: number[]) => {
      const [r, g, b] = c.map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const [a, b] = [lum(mix), lum(bg.slice(0, 3))].sort((x, y) => y - x);
    return (a! + 0.05) / (b! + 0.05);
  });
  expect(ratio).toBeGreaterThanOrEqual(4.5);
});

test('in the paper look, the occasions sit two across on a phone and the holidays three, every name inside its card', async ({ app, browser, screen }) => {
  if (!PAPER) return;
  await browser.setViewport({ width: 390, height: 844 });
  try {
    await app.open('/');
    await expect(screen.getByRole('heading', 'What’s the Occasion?')).toBeVisible();
    const r = await browser.evaluate(async () => {
      await document.fonts.ready;
      const cols = (ul: Element) => new Set([...ul.children].map((li) => Math.round(li.getBoundingClientRect().left))).size;
      const life = document.querySelector('ul[aria-labelledby="by-occasion"]')!;
      const holidays = document.querySelector('ul[aria-label="Holidays"]')!;
      const spill = [...document.querySelectorAll<HTMLElement>('[data-shop-by-card]')]
        .filter((a) => {
          const box = a.getBoundingClientRect();
          const text = a.querySelector('span:last-child')!.getBoundingClientRect();
          return text.left < box.left - 0.5 || text.right > box.right + 0.5 || a.scrollWidth > a.clientWidth;
        })
        .map((a) => a.textContent?.trim());
      return { life: cols(life), holidays: cols(holidays), names: [...holidays.querySelectorAll('a')].map((a) => a.textContent?.trim()), spill };
    });
    expect(r).toEqual({ life: 2, holidays: 3, names: ['Christmas', 'Mother’s Day', 'Father’s Day'], spill: [] });
  } finally {
    await browser.setViewport({ width: 1280, height: 800 });
  }
});

test('in the paper look, everything reads in the one serif, light, with capitals for buttons and the nav', async ({ app, browser }) => {
  if (!PAPER) return;
  await app.open(PRODUCT);
  const face = (sel: string) => browser.evaluate((s) => {
    const el = document.querySelector<HTMLElement>(s)!;
    const cs = getComputedStyle(el);
    return { family: cs.fontFamily.split(',')[0]!.replace(/["']/g, '').trim(), weight: cs.fontWeight, upper: cs.textTransform === 'uppercase' };
  }, sel);
  // riflepaperco.com, measured 2026-12-10: one serif family, light, no sans anywhere.
  expect(await face('h1')).toEqual({ family: 'ButterLu Serif', weight: '300', upper: false });
  expect(await face('[data-shop-actions] p')).toEqual({ family: 'ButterLu Serif', weight: '300', upper: false });
  if (TWO_ROW) {
    // Row one in small capitals, the Who It's For row in title case (riflepaperco.com).
    expect(await face('header button[popovertarget="menu-occasion"]')).toEqual({ family: 'ButterLu Serif', weight: '400', upper: true });
    expect(await face('header nav[aria-label="Shop"] a')).toEqual({ family: 'ButterLu Serif', weight: '400', upper: false });
  } else {
    expect(await face('header nav a')).toEqual({ family: 'ButterLu Serif', weight: '400', upper: true });
  }
  expect((await face('[data-shop-actions] a[href$="/personalize"]')).upper).toBe(true);
  await app.open(EDITOR);
  expect((await face('[data-form] input[type="text"]')).family).toBe('ButterLu Serif');
  expect((await face('[data-form] select')).family).toBe('ButterLu Serif');
  // No faked bold: the serif stops at 500.
  await app.open('/cart');
  expect(await browser.evaluate(() => [...document.querySelectorAll('.font-semibold, .font-bold')].every((el) => Number(getComputedStyle(el).fontWeight) <= 500))).toBe(true);
});

test('a category names its first row of card backgrounds up front and draws them at once', async ({ app }) => {
  const html = await (await fetch(new URL('/collections/grandparent-frames', app.baseUrl))).text();
  const preloaded = [...html.matchAll(/<link rel="preload" href="(\/backgrounds\/card\/[^"]+)" as="image"/g)].map((m) => m[1]);
  expect(preloaded.length).toBeGreaterThan(0);
  expect(preloaded.length).toBeLessThanOrEqual(4);
  // Each is drawn straight away (href), not waiting for the lazy loader (data-href).
  for (const href of preloaded) expect(new RegExp(`<image[^>]* href="${href}"`).test(html)).toBe(true);
});

test('the two-row header: occasion and about left, the wordmark centred, search and cart right, Who It’s For below with flyouts', async ({ app, browser, screen }) => {
  if (!TWO_ROW) return;
  await browser.setViewport({ width: 1440, height: 900 });
  try {
    await app.open('/');
    const layout = await browser.evaluate(() => {
      const box = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      const mid = (r: DOMRect) => r.top + r.height / 2;
      const occasion = box('header button[popovertarget="menu-occasion"]');
      const about = box('header a[href="/pages/about"]');
      const logo = box('header a[aria-label="ButterLu home"]');
      const search = box('header button[popovertarget="site-search"]');
      const cart = box('header a[href="/cart"]');
      const nav = box('header nav[aria-label="Shop"] ul');
      const width = document.documentElement.clientWidth;
      const items = [...document.querySelectorAll('header nav[aria-label="Shop"] > ul > li')].map((li) => li.textContent!.trim());
      return {
        rowOne: [occasion, about, search, cart].every((r) => Math.abs(mid(r) - mid(logo)) < 8),
        leftOrder: occasion.left < about.left && about.right < logo.left,
        rightOrder: logo.right < search.left && search.right < cart.left,
        logoCentre: Math.round(logo.left + logo.width / 2 - width / 2),
        navBelow: nav.top >= logo.bottom,
        navCentre: Math.round(nav.left + nav.width / 2 - width / 2),
        items,
        quickLinks: getComputedStyle(document.querySelector('[data-section="quick-links"]')!).display,
      };
    });
    expect(layout.rowOne).toBe(true);
    expect(layout.leftOrder).toBe(true);
    expect(layout.rightOrder).toBe(true);
    expect(Math.abs(layout.logoCentre)).toBeLessThan(4);
    expect(layout.navBelow).toBe(true);
    expect(Math.abs(layout.navCentre)).toBeLessThan(4);
    expect(layout.items).toEqual(['Grandparents', 'Godparents', 'Parents', 'Aunts & Uncles', 'New Baby', 'Pet Memorial Gifts', 'Create Your Own']);
    // The nav row carries the quick links on desktop, so they are for phones only.
    expect(layout.quickLinks).toBe('none');
    // A group with people under it opens its flyout from the chevron, under the header.
    const nav = screen.getByRole('navigation', 'Shop');
    await expect(nav.getByRole('link', 'Grandparents')).toHaveAttribute('href', '/collections/grandparent-frames');
    await nav.getByRole('button', 'More Grandparents').click();
    const flyout = screen.getByRole('navigation', 'Grandparents');
    await expect(flyout.getByRole('link', 'Grandma')).toHaveAttribute('href', '/collections/grandparent-frames?for=grandma');
    await expect(flyout.getByText('Mimi, Nana, Gigi, Abuela')).toBeVisible();
    expect(await browser.evaluate(() => document.querySelector('#menu-grandparents')!.getBoundingClientRect().top >= document.querySelector('header')!.getBoundingClientRect().bottom - 2)).toBe(true);
    await browser.keyboard.press('Escape');
    await expect(flyout.getByRole('link', 'Grandma')).toBeHidden();
    // A mouse opens a flyout by hovering its item and closes it by leaving.
    const openPanels = () => browser.evaluate(() => [...document.querySelectorAll(':popover-open')].map((p) => p.id));
    await nav.getByRole('link', 'Godparents').hover();
    await expect(screen.getByRole('navigation', 'Godparents').getByRole('link', 'Godmother')).toBeVisible();
    await screen.getByRole('link', 'ButterLu home').hover();
    await expect(screen.getByRole('navigation', 'Godparents').getByRole('link', 'Godmother')).toBeHidden();
    // Passing over the nav leaves a panel the shopper clicked open.
    await screen.getByRole('button', 'Shop by Occasion').click();
    await nav.getByRole('link', 'Grandparents').hover();
    await new Promise((r) => setTimeout(r, 300));
    expect(await openPanels()).toEqual(['menu-occasion']);
    await browser.keyboard.press('Escape');
    // Search: the field takes focus, filters as you type, and Enter opens the first match.
    await screen.getByRole('button', 'Search').click();
    expect(await browser.evaluate(() => document.activeElement?.id ?? null)).toBe('site-search-q');
    await browser.keyboard.type('nana');
    const results = screen.getByRole('list', 'Search results');
    await expect(results.getByRole('link', /^Grandma/)).toBeVisible();
    await expect(results.getByRole('link', /^Godparents/)).toBeHidden();
    await browser.keyboard.type('zzz');
    await expect(screen.getByText(/^No frames match that yet/)).toBeVisible();
    // Enter opens the first match.
    await browser.keyboard.press('Backspace');
    await browser.keyboard.press('Backspace');
    await browser.keyboard.press('Backspace');
    await browser.keyboard.press('Enter');
    await expect(screen.getByRole('heading', 'Grandparent Frames')).toBeVisible();
    expect(await browser.evaluate(() => location.pathname)).toBe('/collections/grandparent-frames');
    // On a phone row two is gone and the quick links take its place.
    await browser.setViewport({ width: 390, height: 844 });
    await app.open('/');
    expect(await browser.evaluate(() => getComputedStyle(document.querySelector('header nav[aria-label="Shop"]')!).display)).toBe('none');
    await expect(screen.getByRole('navigation', 'Quick links')).toBeVisible();
    await expect(screen.getByRole('link', 'ButterLu home')).toBeVisible();
    await expect(screen.getByRole('button', 'Search')).toBeVisible();
  } finally {
    await browser.setViewport({ width: 1280, height: 800 });
  }
});

test('a holiday is promoted in its season: the bar names it and its card moves first', async ({ app, browser, screen }) => {
  // ?on= stands in for today outside production (worker/seasons.ts).
  await app.open('/?on=2026-07-01');
  expect(await browser.evaluate(() => document.querySelectorAll('[data-season-bar], [data-in-season], [data-season-note]').length)).toBe(0);
  if (!flag('occasion-seasons') || !PAPER) return;
  await expect(screen.getByText(/Free U\.S\. shipping/).first()).toBeVisible();
  // Mother's Day 2027 is Sunday May 9; 12 business days before is Thursday Apr 22.
  await app.open('/?on=2027-04-20');
  await expect(screen.getByRole('link', /Mother’s Day is .*May 9 · Order by Apr 22/)).toHaveAttribute('href', '/collections/all?occasion=mothers-day');
  expect(await browser.evaluate(() => document.querySelectorAll('[data-season-bar]').length)).toBe(1);
  const order = await browser.evaluate(() => {
    const holidays = document.querySelector('ul[aria-label="Holidays"]')!;
    const first = [...holidays.parentElement!.children].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)[0];
    const cards = [...holidays.querySelectorAll('li')].sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
    return { holidaysFirst: first === holidays, firstCard: cards[0]!.textContent };
  });
  expect(order.holidaysFirst).toBe(true);
  expect(order.firstCard).toContain('Mother’s Day');
  expect(order.firstCard).toContain('Order by Apr 22');
  // On the last day to order it says so.
  await app.open('/?on=2027-04-22');
  await expect(screen.getByRole('link', /Mother’s Day is .*Last day to order/)).toBeVisible();
});

test('in the paper look, Create Your Own opens a blank editor: Top and Bottom open, sides folded, no ideas, no box round Add to Cart', async ({ app, browser, screen }) => {
  if (!PAPER) return;
  const BLANK = '/products/personalized-picture-frame/personalize';
  await browser.setViewport({ width: 1440, height: 900 });
  try {
    await app.open('/');
    // Every Create Your Own link goes straight to the editor.
    const hrefs = await browser.evaluate(() => [...document.querySelectorAll('a')].filter((a) => a.textContent!.trim() === 'Create Your Own').map((a) => a.getAttribute('href')));
    expect(hrefs.length).toBeGreaterThan(0);
    expect(new Set(hrefs)).toEqual(new Set([BLANK]));
    await app.open(BLANK);
    await expect(screen.getByRole('textbox', /^Top/)).toHaveValue('');
    await expect(screen.getByRole('textbox', /^Bottom/)).toHaveValue('');
    await expect(screen.getByRole('textbox', /^Top/)).toBeVisible();
    await expect(screen.getByRole('textbox', /^Bottom/)).toBeVisible();
    await expect(screen.getByRole('textbox', /^Right/)).toBeHidden();
    await expect(screen.getByRole('textbox', /^Left/)).toBeHidden();
    await expect(screen.getByRole('button', 'Add Text to the Right Side')).toBeVisible();
    await expect(screen.getByRole('button', 'Add Text to the Left Side')).toBeVisible();
    await expect(screen.getByRole('combobox', 'Wording Ideas')).toHaveCount(0);
    await expect(screen.getByRole('button', /^Reset the/)).toHaveCount(0);
    // No card round the button and no words over it.
    const bar = await browser.evaluate(() => {
      const box = document.querySelector('[data-add]')!.parentElement!;
      const cs = getComputedStyle(box);
      return { shadow: cs.boxShadow, position: cs.position, statusSrOnly: document.querySelector('[data-status]')!.classList.contains('sr-only') };
    });
    expect(bar).toEqual({ shadow: 'none', position: 'static', statusSrOnly: true });
    // A blank start is not a draft.
    await new Promise((r) => setTimeout(r, 800));
    expect(await browser.evaluate(() => localStorage.getItem('butterlu.draft.v1:personalized-picture-frame'))).toBe(null);
    // With no words the preview still follows the shape, and Add to Cart points at Top.
    const outline = () => browser.evaluate(() => document.querySelector('[data-preview] svg')!.innerHTML.length);
    const before = await outline();
    await screen.getByText('Rounded').click();
    expect(await outline()).not.toBe(before);
    expect(await browser.evaluate(() => [...document.querySelectorAll('[data-preview] svg text')].map((t) => t.textContent))).toEqual(['Your 4×6 photo']);
    await screen.getByRole('button', /^Add to Cart/).click();
    await expect(screen.getByText('Add your words to at least one side.')).toBeVisible();
    await expect(screen.getByRole('textbox', /^Top/)).toBeFocused();
    // Words that can't print are named under their side.
    await screen.getByRole('textbox', /^Bottom/).fill('Home\u007fSweet');
    await expect(screen.getByText(/^Bottom contains characters that cannot print/)).toBeVisible();
    await screen.getByRole('button', /^Add to Cart/).click();
    await expect(screen.getByRole('textbox', /^Bottom/)).toBeFocused();
    await screen.getByRole('textbox', /^Bottom/).fill('');
    // Words typed into the blank frame show in the preview and the frame goes in the cart.
    await screen.getByRole('textbox', /^Top/).fill('Our Little Nest');
    await expect(screen.getByRole('img', 'Preview of your frame').getByText('Our Little Nest')).toBeVisible();
    await screen.getByRole('button', /^Add to Cart/).click();
    await expect(screen.getByRole('link', 'View Cart & Check Out')).toBeVisible();
  } finally {
    await browser.setViewport({ width: 1280, height: 800 });
  }
});
