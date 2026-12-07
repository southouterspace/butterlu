import type { FrameSpec } from '@butterlu/frame';
import { SIDES, describeDesign, designKey, shopperFit } from '@butterlu/frame/design';
import { asShownNote } from '../catalog/example-names';
import { frameSvg } from '../lib/frame-svg';
import { type CartLine, MAX_QUANTITY, cartLines, clearCart, onCartChange, removeLine, setQuantity } from './cart';
import { fontsReady, placementsInBrowser } from './measure';
import { funnelId, track } from './track';

type Catalog = Record<
  string,
  { name: string; priceCents: number; words?: Record<string, string[]>; asShown?: string; fit?: Pick<FrameSpec, 'backgroundId' | 'backgroundFit'> }
>;
// As formatPrice in src/catalog/products.ts, which this bundle doesn't pull in.
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const money = (c: number) => usd.format(c / 100);
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// A line added as shown can still print our example names or year. Only words that are
// still ours count: a shopper who typed "Ava" meant it.
function stillOurs(design: { sides: Partial<Record<string, { text: string } | undefined>> }, words: Record<string, string[]> = {}, handle: string) {
  const note = asShownNote(SIDES.flatMap((s) => (design.sides[s]?.text && words[s]?.includes(design.sides[s]!.text) ? [design.sides[s]!.text] : [])));
  return note
    ? `<p class="text-sm font-medium text-foreground/80"><span>${esc(note)}</span> <a class="underline underline-offset-4" href="/products/${esc(handle)}/personalize">Personalize</a></p>`
    : '';
}

// Background size and position are the design's, as checkout prints them, whatever a
// line saved earlier carries.
function asPrinted(design: FrameSpec, fit: Catalog[string]['fit']): FrameSpec {
  const { backgroundFit: _saved, ...rest } = design;
  const f = fit ? shopperFit(fit, design.shape, design.backgroundId) : undefined;
  return f ? { ...rest, backgroundFit: f } : rest;
}

export function mountCart(root: HTMLElement) {
  const catalog = JSON.parse(root.dataset.catalog ?? '{}') as Catalog;
  // Stage builds carry worst-case lines; ?data=worst shows them and ?data=empty an empty
  // cart, without touching the shopper's real one. Production pages have no data-demo-lines.
  const demo = new URLSearchParams(location.search).get('data');
  const demoLines: CartLine[] | null = !root.dataset.demoLines
    ? null
    : demo === 'worst'
      ? (JSON.parse(root.dataset.demoLines) as CartLine[])
      : demo === 'empty'
        ? []
        : null;
  const linesNow = () => (demoLines ?? cartLines()).filter((l) => catalog[l.handle]);
  const list = root.querySelector<HTMLElement>('[data-lines]')!;
  const empty = root.querySelector<HTMLElement>('[data-empty]')!;
  const summary = root.querySelector<HTMLElement>('[data-summary]')!;
  const subtotal = root.querySelector<HTMLElement>('[data-subtotal]')!;
  const status = root.querySelector<HTMLElement>('[data-status]')!;
  const checkout = root.querySelector<HTMLButtonElement>('[data-checkout]')!;
  // The demo is for looking only: checkout would charge the real cart, not these lines.
  if (demoLines) checkout.disabled = true;

  function render() {
    // Re-rendering replaces the list, so keep keyboard focus on the quantity being changed.
    const focusedKey = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-key]')?.dataset.key;
    const focusedQty = (document.activeElement as HTMLElement | null)?.matches('[data-qty]');
    // Drop lines whose product is gone from the catalog.
    const lines = linesNow();
    empty.hidden = lines.length > 0;
    summary.hidden = lines.length === 0;
    list.innerHTML = lines
      .map((l, i) => {
        const p = catalog[l.handle]!;
        const design = asPrinted(l.design, p.fit);
        const svg = frameSvg(design, placementsInBrowser(design), { idPrefix: `line-${i}`, photoHint: false, size: 'card' });
        const qty = Array.from({ length: MAX_QUANTITY }, (_, n) => n + 1)
          .map((n) => `<option value="${n}"${n === l.quantity ? ' selected' : ''}>${n}</option>`)
          .join('');
        // A line as designed shows no details; a personalized one lists what changed hands.
        const personalized = p.asShown !== designKey(design);
        const details = personalized ? `<p class="text-sm break-words text-muted-foreground">${esc(describeDesign(design))}</p>` : '';
        // Phones stack the card so the mockup shows full width; from sm up it sits beside.
        return `<li class="grid gap-4 rounded-4xl bg-card p-3 shadow-sm ring-1 ring-foreground/5 sm:grid-cols-[9rem_minmax(0,1fr)] sm:p-4" data-key="${esc(l.key)}">
          <a class="block self-start rounded-3xl bg-muted p-4 sm:p-2" href="/products/${esc(l.handle)}" aria-hidden="true" tabindex="-1">${svg}</a>
          <div class="flex min-w-0 flex-col gap-1 px-1 pb-1 sm:p-0">
            <h2 class="text-base leading-snug font-medium tracking-normal">${esc(p.name)}</h2>
            ${details}${stillOurs(design, p.words, l.handle)}
            <div class="mt-auto flex flex-wrap items-center justify-between gap-3 pt-2">
              <label class="flex items-center gap-2 text-sm">Qty
                <select class="select-chevron h-9 appearance-none rounded-3xl border border-transparent bg-input/50 pr-8 pl-3 text-base tabular-nums outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring md:pointer-fine:text-sm" data-qty aria-label="Quantity of ${esc(p.name)}">${qty}</select>
              </label>
              <span class="font-medium tabular-nums" data-line-total>${money(p.priceCents * l.quantity)}</span>
            </div>
            <button type="button" class="self-start py-1 text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground" data-remove>Remove</button>
          </div></li>`;
      })
      .join('');
    if (focusedKey && focusedQty) {
      for (const li of list.querySelectorAll<HTMLElement>('[data-key]')) if (li.dataset.key === focusedKey) li.querySelector<HTMLElement>('[data-qty]')?.focus();
    }
    subtotal.textContent = money(lines.reduce((s, l) => s + catalog[l.handle]!.priceCents * l.quantity, 0));
  }

  list.addEventListener('change', (e) => {
    const input = (e.target as HTMLElement).closest<HTMLSelectElement>('[data-qty]');
    const key = input?.closest<HTMLElement>('[data-key]')?.dataset.key;
    if (input && key) setQuantity(key, Number(input.value));
  });
  list.addEventListener('click', (e) => {
    const key = (e.target as HTMLElement).closest('[data-remove]') && (e.target as HTMLElement).closest<HTMLElement>('[data-key]')?.dataset.key;
    if (key) removeLine(key);
  });

  checkout.addEventListener('click', async () => {
    checkout.disabled = true;
    status.textContent = 'Taking you to secure checkout…';
    const lines = cartLines().filter((l) => catalog[l.handle]);
    track('checkout_click', { v: lines.reduce((s, l) => s + catalog[l.handle]!.priceCents * l.quantity, 0) });
    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ fid: funnelId(), items: cartLines().map((l) => ({ handle: l.handle, quantity: l.quantity, design: l.design })) }),
      });
      const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (res.ok && data.url) {
        window.location.assign(data.url);
        return;
      }
      track('checkout_error', { d: `http_${res.status}` });
      status.textContent = data.error ?? 'Checkout is not available right now. Please try again in a moment.';
    } catch {
      track('checkout_error', { d: 'network' });
      status.textContent = 'We could not reach checkout. Check your connection and try again.';
    }
    checkout.disabled = false;
  });

  render();
  onCartChange(render);
  void fontsReady().then(render);
  // Exposed for the order-complete page.
  (window as unknown as { butterluClearCart?: () => void }).butterluClearCart = clearCart;
}
