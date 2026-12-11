// Product page reviews (components/reviews/Reviews.astro). The page carries the first
// few reviews; the rest come from the section's data-src once it nears the screen or a
// shopper touches a control. Filters (stars, photos, a topic) combine; the sort and
// "Show more" work on what's left. The photo viewer is a modal <dialog>.
import type { Review } from '../catalog/reviews';

const PAGE = 10;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const date = (d: string) => {
  const [y, m, day] = d.split('-').map(Number);
  return `${MONTHS[m! - 1]} ${day}, ${y}`;
};
const fmt = (n: number) => n.toLocaleString('en-US');
const photo = (id: string, size: 'card' | 'full') => `/review-photos/${size}/${id}.webp`;

interface Boot {
  featured: Review[];
  strip: Review[];
  listed: number;
  photos: number;
}

function init(root: HTMLElement) {
  const $ = <T extends Element>(s: string) => root.querySelector<T>(s);
  const $$ = <T extends Element>(s: string) => [...root.querySelectorAll<T>(s)];
  const boot = JSON.parse($('[data-review-boot]')!.textContent!) as Boot;
  const list = $<HTMLUListElement>('[data-review-list]')!;
  const tpl = $<HTMLTemplateElement>('[data-review-template]')!;
  const status = $<HTMLElement>('[data-review-status]')!;
  const more = $<HTMLButtonElement>('[data-review-more]');
  const empty = $<HTMLElement>('[data-review-empty]')!;
  const clear = $<HTMLButtonElement>('[data-review-clear]')!;
  const sort = $<HTMLSelectElement>('[data-review-sort]')!;
  const viewer = $<HTMLDialogElement>('[data-review-viewer]')!;

  let all: Review[] | null = null;
  let loading: Promise<Review[]> | null = null;
  const stars = new Set<number>();
  let topic: string | null = null;
  let photosOnly = false;
  let shown = boot.featured.length;
  let current: Review[] = boot.featured;

  const load = () =>
    (loading ??= fetch(root.dataset.src!)
      .then((r) => (r.ok ? (r.json() as Promise<Review[]>) : Promise.reject(new Error(String(r.status)))))
      .then((rows) => (all = rows))
      .catch(() => {
        loading = null;
        return boot.featured;
      }));

  function fill(li: HTMLElement, r: Review, inViewer = false) {
    const name = r.n ?? 'A customer';
    li.querySelector<HTMLElement>('[data-stars]')!.style.setProperty('--fill', `${r.r * 20}%`);
    li.querySelector('[data-rating-text]')!.textContent = `${r.r} out of 5 stars`;
    li.querySelector('[data-name]')!.textContent = name;
    const t = li.querySelector<HTMLTimeElement>('[data-date]')!;
    t.dateTime = r.d;
    t.textContent = date(r.d);
    li.querySelector('[data-text]')!.textContent = r.t;
    const b = li.querySelector<HTMLButtonElement>('[data-photo-btn]')!;
    b.hidden = inViewer || !r.p;
    if (r.p && !inViewer) {
      b.dataset.photo = r.p;
      b.setAttribute('aria-label', `See ${name}’s photo`);
      b.querySelector('img')!.src = photo(r.p, 'card');
    }
    return li;
  }
  const item = (r: Review, inViewer = false) => fill(tpl.content.firstElementChild!.cloneNode(true) as HTMLElement, r, inViewer);

  // "Read more" only where the clamp actually cut the words.
  function clamps(scope: ParentNode) {
    for (const li of scope.querySelectorAll<HTMLElement>('[data-review]')) {
      const p = li.querySelector<HTMLElement>('[data-text]')!;
      const btn = li.querySelector<HTMLButtonElement>('[data-read-more]')!;
      if (btn.dataset.ready) continue;
      btn.dataset.ready = '1';
      btn.hidden = p.scrollHeight <= p.clientHeight + 2;
      btn.addEventListener('click', () => {
        const open = btn.getAttribute('aria-expanded') !== 'true';
        p.classList.toggle('line-clamp-5', !open);
        btn.setAttribute('aria-expanded', String(open));
        btn.textContent = open ? 'Read Less' : 'Read More';
      });
    }
  }

  const ORDER: Record<string, (a: Review, b: Review) => number> = {
    newest: (a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : 0),
    highest: (a, b) => b.r - a.r || (a.d < b.d ? 1 : -1),
    lowest: (a, b) => a.r - b.r || (a.d < b.d ? 1 : -1),
  };
  const filtering = () => stars.size > 0 || topic !== null || photosOnly;

  function matches() {
    const rows = (all ?? boot.featured).filter(
      (r) => (stars.size === 0 || stars.has(r.r)) && (!photosOnly || r.p) && (topic === null || r.k?.includes(topic)),
    );
    const order = ORDER[sort.value];
    return order ? [...rows].sort(order) : rows; // featured: the file's own order
  }

  function render(keepCount = false) {
    current = matches();
    if (!keepCount) shown = Math.min(PAGE, current.length);
    list.replaceChildren(...current.slice(0, shown).map((r) => item(r)));
    clamps(list);
    const total = all || filtering() ? current.length : boot.listed;
    status.textContent = current.length
      ? `Showing ${fmt(Math.min(shown, current.length))} of ${fmt(total)} ${filtering() ? 'matching ' : ''}review${total === 1 ? '' : 's'}`
      : 'No reviews match these filters';
    empty.hidden = current.length > 0;
    if (more) more.hidden = shown >= current.length;
    clear.hidden = !filtering();
  }

  async function update() {
    await load();
    render();
  }

  // Controls
  for (const b of $$<HTMLButtonElement>('[data-star-filter]')) {
    b.addEventListener('click', () => {
      const n = Number(b.dataset.starFilter);
      if (stars.has(n)) stars.delete(n);
      else stars.add(n);
      b.setAttribute('aria-pressed', String(stars.has(n)));
      void update();
    });
  }
  for (const b of $$<HTMLButtonElement>('[data-topic]')) {
    b.addEventListener('click', () => {
      topic = topic === b.dataset.topic ? null : b.dataset.topic!;
      for (const o of $$('[data-topic]')) o.setAttribute('aria-pressed', String(o === b && topic !== null));
      void update();
    });
  }
  const photoChip = $<HTMLButtonElement>('[data-photo-filter]');
  photoChip?.addEventListener('click', () => {
    photosOnly = !photosOnly;
    photoChip.setAttribute('aria-pressed', String(photosOnly));
    void update();
  });
  sort.addEventListener('change', () => void update());
  clear.addEventListener('click', () => {
    stars.clear();
    topic = null;
    photosOnly = false;
    for (const b of $$('[data-star-filter],[data-topic],[data-photo-filter]')) b.setAttribute('aria-pressed', 'false');
    void update();
  });
  more?.addEventListener('click', async () => {
    const before = shown;
    await load();
    if (current === boot.featured) current = matches();
    shown = Math.min(before + PAGE, current.length);
    render(true);
    // Move focus to the first new review, so keyboard and screen reader users carry on there.
    const first = list.children[before]?.querySelector<HTMLElement>('[data-name]');
    if (first) {
      first.tabIndex = -1;
      first.focus({ preventScroll: false });
    }
  });

  // Photo viewer
  let photos: Review[] = boot.strip;
  let at = 0;
  const img = viewer.querySelector<HTMLImageElement>('[data-viewer-img]')!;
  const count = viewer.querySelector<HTMLElement>('[data-viewer-count]')!;
  const holder = viewer.querySelector<HTMLUListElement>('[data-viewer-review]')!;
  const prev = viewer.querySelector<HTMLButtonElement>('[data-viewer-prev]')!;
  const next = viewer.querySelector<HTMLButtonElement>('[data-viewer-next]')!;
  function show(i: number) {
    at = (i + photos.length) % photos.length;
    const r = photos[at]!;
    img.src = photo(r.p!, 'full');
    img.alt = `Photo from ${r.n ?? 'a customer'}’s review`;
    count.textContent = `${fmt(at + 1)} of ${fmt(photos.length)}`;
    holder.replaceChildren(item(r, true));
    prev.hidden = next.hidden = photos.length < 2;
    // Fetch the neighbours now, so the next tap is instant.
    for (const j of [at + 1, at - 1]) {
      const n = photos[(j + photos.length) % photos.length];
      if (n?.p) new Image().src = photo(n.p, 'full');
    }
  }
  function open(set: Review[], i: number) {
    photos = set.filter((r) => r.p);
    if (!photos.length) return;
    show(Math.max(0, i));
    viewer.showModal();
  }
  prev.addEventListener('click', () => show(at - 1));
  next.addEventListener('click', () => show(at + 1));
  viewer.querySelector('[data-viewer-close]')!.addEventListener('click', () => viewer.close());
  viewer.addEventListener('click', (e) => {
    if (e.target === viewer) viewer.close(); // the backdrop
  });
  viewer.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') show(at - 1);
    else if (e.key === 'ArrowRight') show(at + 1);
  });
  let touchX = 0;
  img.parentElement!.addEventListener('touchstart', (e) => (touchX = e.touches[0]!.clientX), { passive: true });
  img.parentElement!.addEventListener('touchend', (e) => {
    const dx = e.changedTouches[0]!.clientX - touchX;
    if (Math.abs(dx) > 40) show(at + (dx < 0 ? 1 : -1));
  });

  // Every photo with a review, newest first, once the file is in; the strip until then.
  const allPhotos = () => (all ? all.filter((r) => r.p) : boot.strip);
  // The strip is the first photos of the file's own order, so its index holds in the full set.
  for (const b of $$<HTMLButtonElement>('[data-strip]'))
    b.addEventListener('click', async () => {
      await load();
      open(allPhotos(), Number(b.dataset.strip));
    });
  $('[data-photo-all]')?.addEventListener('click', async () => {
    await load();
    open(allPhotos(), 0);
  });
  list.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('[data-photo-btn]');
    if (!b) return;
    const withPhotos = current.filter((r) => r.p);
    open(withPhotos, withPhotos.findIndex((r) => r.p === b.dataset.photo));
  });

  clamps(list);
  // Start the fetch before anyone touches a control, once the section is near.
  new IntersectionObserver(
    (entries, io) => {
      if (entries.some((e) => e.isIntersecting)) {
        io.disconnect();
        void load();
      }
    },
    { rootMargin: '600px 0px' },
  ).observe(root);
}

for (const root of document.querySelectorAll<HTMLElement>('[data-reviews]')) init(root);
