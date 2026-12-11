// Live editor on the Personalize screen. Reads the form into a FrameSpec, checks it
// with the shared design rules, fits the text with the shared layout rules, and
// redraws the preview. The spec it adds to the cart is what the print file is made from.
// Changes are kept on this device as a draft, so a shopper who leaves and comes back
// finds their words where they left them.
import { FONTS, type FrameSpec, type HexColor, SIDES, type Side, backgroundById } from '@butterlu/frame';
import { SIDE_LABEL, TEXT_COLORS, parseDesign, shopperFit } from '@butterlu/frame/design';
import { backgroundUrl, frameSvg } from '../lib/frame-svg';
import { loadNow, whenIdle } from './idle';
import { addToCart } from './cart';
import { standInNote } from '../catalog/example-names';
import { track } from './track';
import { fontsReady, placementsInBrowser } from './measure';

interface Config {
  handle: string;
  preset: FrameSpec;
  /** Sides whose field stays open with no words in it (Create Your Own: top and bottom). */
  openSides?: Side[];
}

export function mountCustomizer(root: HTMLElement) {
  const config = JSON.parse(root.dataset.customizer ?? '{}') as Config;
  const form = root.querySelector<HTMLFormElement>('[data-form]')!;
  const preview = root.querySelector<HTMLElement>('[data-preview]')!;
  const status = root.querySelector<HTMLElement>('[data-status]')!;
  // The paper look keeps the status line for screen readers only and never greys out Add
  // to Cart: a tap with no words points at the field instead (Justin, 2026-12-11).
  const quiet = status.hasAttribute('data-status-quiet');
  const openSides = new Set(config.openSides ?? []);
  const addButton = root.querySelector<HTMLButtonElement>('[data-add]')!;
  const backgroundNames = root.querySelectorAll<HTMLElement>('[data-background-name]');
  const backgroundThumb = root.querySelector<HTMLImageElement>('[data-bg-thumb]');
  const picker = root.querySelector<HTMLDialogElement>('[data-bg-picker]');
  const moreSummary = root.querySelector<HTMLElement>('[data-more-summary]');
  const resetButton = root.querySelector<HTMLButtonElement>('[data-reset]');
  const addedLink = root.querySelector<HTMLAnchorElement>('[data-added]');
  const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | RadioNodeList | null;
  const value = (name: string) => {
    const f = field(name);
    return f && 'value' in f ? f.value : '';
  };

  function readSpec(): FrameSpec | { errors: string[] } {
    const color = value('color');
    const sides: Partial<Record<Side, unknown>> = {};
    for (const side of SIDES) {
      const text = value(`text-${side}`);
      if (text.trim() === '') continue;
      const preset = config.preset.sides[side];
      sides[side] = {
        text,
        fontId: value(`font-${side}`),
        ...(preset?.rotation !== undefined ? { rotation: preset.rotation } : {}),
        ...(color !== 'auto' ? { color: color as HexColor } : {}),
      };
    }
    // Size and position are the design's (set in admin), so the preview shows what prints.
    const shape = value('shape') as FrameSpec['shape'];
    const backgroundFit = shopperFit(config.preset, shape, value('background'));
    const r = parseDesign({ shape, backgroundId: value('background'), sides, backgroundFit });
    return r.ok ? r.spec : { errors: r.errors };
  }

  let current: FrameSpec | null = config.preset;
  // The words we last filled each side with: the design's, then an idea's.
  const ours: Partial<Record<Side, string>> = Object.fromEntries(SIDES.map((side) => [side, config.preset.sides[side]?.text ?? '']));

  const fontName = (id: string) => FONTS.find((f) => f.id === id)?.name.replace(/ (Bold|SemiBold)$/, '') ?? id;
  // What the form holds, and what it holds for the preset. The baseline comes from the
  // preset, not the page's first state, because a browser can restore edits on reload.
  const snapshot = () =>
    JSON.stringify(Object.fromEntries([...new FormData(form).entries()].map(([k, v]) => [k, String(v)]).sort()));
  const p0 = config.preset;
  const original = JSON.stringify(
    Object.fromEntries(
      [
        ['shape', p0.shape],
        ['background', p0.backgroundId],
        ['color', Object.values(p0.sides).find((s) => s?.color)?.color ?? 'auto'],
        ...SIDES.flatMap((side) => [
          [`text-${side}`, p0.sides[side]?.text ?? ''],
          [`font-${side}`, p0.sides[side]?.fontId ?? 'playfair-display-bold'],
        ]),
      ].sort(),
    ),
  );

  // The little things that echo the choices: background name and thumb, the
  // collapsed "Fonts and color" line, and "Start over" only once something changed.
  function syncChrome() {
    const bg = backgroundById(value('background'));
    for (const el of backgroundNames) el.textContent = bg?.name ?? '';
    if (backgroundThumb && bg) backgroundThumb.src = `/backgrounds/thumb/${bg.id}.webp`;
    if (moreSummary) {
      const fonts = [...new Set(SIDES.filter((s) => value(`text-${s}`).trim()).map((s) => fontName(value(`font-${s}`))))];
      const color = value('color');
      const colorName = color === 'auto' ? 'Best for the Background' : (TEXT_COLORS.find((c) => c.hex === color)?.name ?? color);
      moreSummary.textContent = [fonts.join(', '), colorName].filter(Boolean).join(' · ');
    }
    // Only sides with words get a font choice; an empty side has nothing to style.
    for (const row of root.querySelectorAll<HTMLElement>('[data-font-row]')) row.hidden = !value(`text-${row.dataset.fontRow}`).trim();
    // A side that still holds the words we put there (the design's or an idea's) says
    // which stand-ins to swap. The shopper's own words never get the note.
    for (const note of root.querySelectorAll<HTMLElement>('[data-example]')) {
      const side = note.dataset.example as Side;
      const text = value(`text-${side}`);
      note.textContent = text === ours[side] ? standInNote(text) : '';
    }
    const designed = snapshot() === original;
    if (resetButton) resetButton.hidden = designed;
    // The paper look's per-side reset shows once that side's words differ from the design's.
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-side-reset]')) {
      const side = b.dataset.sideReset as Side;
      b.hidden = value(`text-${side}`) === (config.preset.sides[side]?.text ?? '');
    }
    saveDraft(designed);
  }

  // Sides with no words stay folded to an "Add Text" button until the shopper opens one.
  // A side opens whenever it gets words; it folds again only on a fresh start (load,
  // an idea, undo, reset), never while the shopper is typing in it.
  const sideAdds = root.querySelector<HTMLElement>('[data-side-adds]');
  const sideRow = (side: Side) => root.querySelector<HTMLElement>(`[data-side-row="${side}"]`);
  const sideAdd = (side: Side) => root.querySelector<HTMLButtonElement>(`[data-side-add="${side}"]`);
  // With no words anywhere, the design's first side stays open so there's a field to type in.
  const firstSide = SIDES.find((s) => config.preset.sides[s]?.text) ?? 'top';
  function syncSides(foldEmpty: boolean) {
    const anyWords = SIDES.some((side) => value(`text-${side}`).trim());
    for (const side of SIDES) {
      const row = sideRow(side);
      const add = sideAdd(side);
      if (!row || !add) continue;
      if (value(`text-${side}`).trim() || openSides.has(side) || (!anyWords && side === firstSide)) row.hidden = false;
      else if (foldEmpty && !row.contains(document.activeElement)) row.hidden = true;
      add.hidden = !row.hidden;
    }
    if (sideAdds) sideAdds.hidden = SIDES.every((side) => !sideRow(side)?.hidden);
  }
  sideAdds?.addEventListener('click', (e) => {
    const side = (e.target as Element | null)?.closest<HTMLButtonElement>('[data-side-add]')?.dataset.sideAdd as Side | undefined;
    if (!side) return;
    const row = sideRow(side);
    if (row) row.hidden = false;
    syncSides(false);
    (field(`text-${side}`) as HTMLInputElement | null)?.focus();
  });
  const firstOpenInput = () => {
    const side = SIDES.find((s) => !sideRow(s)?.hidden) ?? firstSide;
    return field(`text-${side}`) as HTMLInputElement;
  };

  // The draft: every field, kept on this device for 30 days, and dropped once the
  // form is back to our design or the frame goes in the cart.
  const DRAFT = `butterlu.draft.v1:${config.handle}`;
  const DRAFT_MS = 30 * 24 * 60 * 60 * 1000;
  let restoring = true;
  let saved = '';
  let saveTimer = 0;
  let pendingSave: (() => void) | null = null;
  // Written a moment after the last change (a slider drag is many changes), only when
  // the fields differ, so a visit with no edit doesn't extend the 30 days. Nothing is
  // kept once the frame is in the cart, until the next edit.
  function saveDraft(designed: boolean) {
    if (restoring || status.dataset.kind === 'added') return;
    clearTimeout(saveTimer);
    pendingSave = () => {
      pendingSave = null;
      const fields = JSON.stringify([...new FormData(form).entries()].map(([k, v]) => [k, String(v)]));
      if (!designed && fields === saved) return;
      saved = designed ? '' : fields;
      try {
        if (designed) localStorage.removeItem(DRAFT);
        else localStorage.setItem(DRAFT, JSON.stringify({ at: Date.now(), fields: JSON.parse(fields) }));
      } catch {
        // Storage is off or full: the editor works the same, it just won't remember.
      }
    };
    saveTimer = window.setTimeout(pendingSave, 400);
  }
  // Leaving within that moment still keeps the last change.
  addEventListener('pagehide', () => pendingSave?.());
  function dropDraft() {
    clearTimeout(saveTimer);
    pendingSave = null;
    saved = '';
    try {
      localStorage.removeItem(DRAFT);
    } catch {
      // Nothing was kept.
    }
  }
  function readDraft(): { at?: unknown; fields?: unknown } | null {
    try {
      return JSON.parse(localStorage.getItem(DRAFT) ?? 'null') as { at?: unknown; fields?: unknown } | null;
    } catch {
      return null;
    }
  }
  function restoreDraft(): boolean {
    const draft = readDraft();
    if (!draft) return false;
    if (typeof draft.at !== 'number' || !Array.isArray(draft.fields) || Date.now() - draft.at > DRAFT_MS) {
      dropDraft();
      return false;
    }
    // Only values the form offers today: a background or font may have been retired.
    // Fonts and colour the shopper can't see (the paper look hides them) stay the design's.
    const fixedLook = !!root.querySelector('[data-more][hidden]');
    for (const pair of draft.fields as unknown[]) {
      if (!Array.isArray(pair) || typeof pair[0] !== 'string' || typeof pair[1] !== 'string') continue;
      const [name, v] = pair as [string, string];
      if (fixedLook && (name === 'color' || name.startsWith('font-'))) continue;
      const f = field(name);
      if (!f) continue;
      if (f instanceof RadioNodeList) {
        if ([...f].some((r) => (r as HTMLInputElement).value === v)) f.value = v;
      } else if (f instanceof HTMLSelectElement) {
        if ([...f.options].some((o) => o.value === v)) f.value = v;
      } else if (f.type === 'text') {
        f.value = v.slice(0, f.maxLength > 0 ? f.maxLength : undefined);
      } else {
        f.value = v;
      }
    }
    // As restored, so the redraws that follow don't count as a new edit.
    saved = JSON.stringify([...new FormData(form).entries()].map(([k, v]) => [k, String(v)]));
    return true;
  }


  // Backgrounds: the preview keeps showing the last decoded background until the
  // chosen one is ready, so it never flashes blank. Hovering, pressing or focusing
  // a swatch starts the download early.
  const ready = new Set<string>([config.preset.backgroundId]);
  const loading = new Set<string>();
  let shownBackground: string = config.preset.backgroundId;
  let wantedBackground = shownBackground;
  function warm(id: string) {
    if (!id || ready.has(id) || loading.has(id)) return;
    loading.add(id);
    const img = new Image();
    img.src = backgroundUrl(id);
    img.decode().then(
      () => {
        loading.delete(id);
        ready.add(id);
        if (id === wantedBackground) render();
      },
      () => {
        // Failed: don't mark it ready (a later press retries), but stop holding the
        // old background; the preview's own <image> tries the chosen one.
        loading.delete(id);
        if (id === wantedBackground) {
          shownBackground = id;
          render();
        }
      },
    );
  }

  function render() {
    const spec = readSpec();
    for (const el of root.querySelectorAll<HTMLElement>('[data-warn]')) el.textContent = '';
    syncChrome();
    if ('errors' in spec) {
      current = null;
      addButton.disabled = !quiet;
      const noWords = spec.errors.length === 1 && spec.errors[0] === 'give text for at least one side';
      // Quiet, a blank start says nothing until Add to Cart is tapped.
      status.textContent = quiet && noWords ? '' : noWords ? 'Add words to at least one side.' : `Check your design: ${spec.errors.join('; ')}`;
      // Quiet (paper look): a problem with a side's words shows under that side, as the
      // status line is for screen readers only.
      if (quiet) {
        for (const err of spec.errors) {
          const m = /^(top|right|bottom|left): (.*)$/.exec(err);
          const el = m && root.querySelector<HTMLElement>(`[data-warn="${m[1]}"]`);
          if (el) el.textContent = `${SIDE_LABEL[m![1] as Side]} ${m![2]}.`;
        }
      }
      // Quiet: with no words yet the preview still follows shape and background.
      if (quiet && noWords) {
        const shape = value('shape') as FrameSpec['shape'];
        const backgroundId = value('background') as FrameSpec['backgroundId'];
        const backgroundFit = shopperFit(config.preset, shape, backgroundId);
        draw({ shape, backgroundId, sides: {}, ...(backgroundFit ? { backgroundFit } : {}) } as FrameSpec);
      }
      return;
    }
    current = spec;
    addButton.disabled = false;
    // A message that outlives redraws (added to cart) waits for the next edit.
    if (!status.dataset.kind) status.textContent = '';
    draw(spec);
  }

  function draw(spec: FrameSpec) {
    const placements = placementsInBrowser(spec);
    wantedBackground = spec.backgroundId;
    if (ready.has(spec.backgroundId)) shownBackground = spec.backgroundId;
    else if (shownBackground !== spec.backgroundId) warm(spec.backgroundId);
    preview.setAttribute('aria-busy', String(shownBackground !== spec.backgroundId));
    // Until the chosen background loads, the one still showing keeps its own size and position.
    const shown = { ...spec, backgroundId: shownBackground as typeof spec.backgroundId, backgroundFit: shopperFit(config.preset, spec.shape, shownBackground) };
    if (!shown.backgroundFit) delete shown.backgroundFit;
    preview.innerHTML = frameSvg(shown, placements, { idPrefix: 'pdp', label: 'Preview of your frame' });
    for (const p of placements) {
      for (const w of p.warnings) {
        const el = root.querySelector<HTMLElement>(`[data-warn="${p.side}"]`);
        if (el) el.textContent = `${SIDE_LABEL[p.side]} is long, so it prints small (${w.sizePt.toFixed(0)} pt). Shorter words will print larger.`;
      }
    }
  }

  function reset() {
    const p = config.preset;
    clearIdeaUndo();
    for (const side of SIDES) ours[side] = p.sides[side]?.text ?? '';
    (field('shape') as RadioNodeList).value = p.shape;
    (field('background') as RadioNodeList).value = p.backgroundId;
    for (const side of SIDES) {
      (field(`text-${side}`) as HTMLInputElement).value = p.sides[side]?.text ?? '';
      (field(`font-${side}`) as HTMLSelectElement).value = p.sides[side]?.fontId ?? 'playfair-display-bold';
    }
    (field('color') as HTMLSelectElement).value = Object.values(p.sides).find((s) => s?.color)?.color ?? 'auto';
    edited();
    render();
    syncSides(true);
    // The button hides itself now, so put focus somewhere useful and say what happened.
    firstOpenInput().focus();
    status.textContent = 'Back to our design.';
  }

  // Enter (the phone keyboard's "Done") closes the keyboard; it never adds to the cart.
  form.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement;
    if (e.key === 'Enter' && t instanceof HTMLInputElement && t.type === 'text') {
      e.preventDefault();
      t.blur();
    }
  });

  // Any change after an add brings the Add to Cart button back for the new version.
  function edited() {
    if (!status.dataset.kind) return;
    status.dataset.kind = '';
    status.textContent = '';
    addButton.hidden = false;
    if (addedLink) addedLink.hidden = true;
  }

  let customized = false;
  let clearIdeaUndo = () => {};
  form.addEventListener('input', (e) => {
    // The wording-idea dropdown is not part of the design; its change handler fills the words.
    if ((e.target as Element | null)?.matches('[data-idea-select]')) return;
    if (!customized) track('customize');
    customized = true;
    edited();
    render();
  });
  resetButton?.addEventListener('click', reset);
  // One side back to the design's words; the rest of the frame stays as the shopper set it.
  form.addEventListener('click', (e) => {
    const b = (e.target as Element | null)?.closest<HTMLButtonElement>('[data-side-reset]');
    if (!b) return;
    const side = b.dataset.sideReset as Side;
    const input = field(`text-${side}`) as HTMLInputElement;
    clearIdeaUndo();
    input.value = config.preset.sides[side]?.text ?? '';
    ours[side] = input.value;
    edited();
    render();
    input.focus();
    status.textContent = `${side[0]!.toUpperCase()}${side.slice(1)} words are back to our design.`;
  });

  // A wording idea fills every side it names and clears the rest; fonts stay as chosen.
  // The words it replaced come back with Undo until the shopper types again.
  const ideasBox = root.querySelector<HTMLElement>('[data-ideas]');
  const undoIdea = root.querySelector<HTMLButtonElement>('[data-idea-undo]');
  // The paper look offers the ideas as a dropdown; the classic look as a strip of drawings.
  const ideaSelect = root.querySelector<HTMLSelectElement>('[data-idea-select]');
  let beforeIdea: Partial<Record<Side, string>> | null = null;
  let oursBeforeIdea: Partial<Record<Side, string>> = {};
  const setTexts = (texts: Partial<Record<Side, string>>) => {
    for (const side of SIDES) (field(`text-${side}`) as HTMLInputElement).value = texts[side] ?? '';
  };
  if (ideasBox) ideasBox.hidden = false;
  clearIdeaUndo = () => {
    beforeIdea = null;
    if (undoIdea) undoIdea.hidden = true;
    if (ideaSelect) ideaSelect.value = '';
  };
  const useIdea = (idea: Partial<Record<Side, string>>) => {
    if (!beforeIdea) {
      beforeIdea = Object.fromEntries(SIDES.map((side) => [side, value(`text-${side}`)]));
      oursBeforeIdea = { ...ours };
    }
    setTexts(idea);
    for (const side of SIDES) ours[side] = idea[side] ?? '';
    if (!customized) track('customize');
    customized = true;
    edited();
    render();
    syncSides(true);
    if (undoIdea) undoIdea.hidden = false;
    status.textContent = 'Wording idea added. Edit any line to make it yours.';
  };
  ideasBox?.addEventListener('click', (e) => {
    const button = (e.target as Element | null)?.closest<HTMLButtonElement>('[data-idea]');
    if (button) useIdea(JSON.parse(button.dataset.idea ?? '{}') as Partial<Record<Side, string>>);
  });
  ideaSelect?.addEventListener('change', () => {
    if (ideaSelect.value) useIdea(JSON.parse(ideaSelect.value) as Partial<Record<Side, string>>);
  });
  undoIdea?.addEventListener('click', () => {
    if (beforeIdea) {
      setTexts(beforeIdea);
      Object.assign(ours, oursBeforeIdea);
    }
    beforeIdea = null;
    undoIdea.hidden = true;
    if (ideaSelect) ideaSelect.value = '';
    edited();
    render();
    syncSides(true);
    status.textContent = 'Your words are back.';
    firstOpenInput().focus();
  });
  // Typing makes the current words the shopper's own, so there's nothing to undo.
  form.addEventListener('input', (e) => {
    if (e.target === ideaSelect) return;
    beforeIdea = null;
    if (undoIdea) undoIdea.hidden = true;
    if (ideaSelect) ideaSelect.value = '';
  });

  const swatchValue = (e: Event) =>
    (e.target as Element | null)?.closest('label')?.querySelector<HTMLInputElement>('input[name="background"]')?.value ?? '';
  // Pressing or focusing a swatch warms its full image at once. A mouse resting on
  // one for 200 ms does too; merely sweeping across the grid downloads nothing.
  for (const type of ['pointerdown', 'focusin']) form.addEventListener(type, (e) => warm(swatchValue(e)));
  let hoverTimer = 0;
  form.addEventListener('pointerover', (e) => {
    if ((e as PointerEvent).pointerType !== 'mouse') return;
    clearTimeout(hoverTimer);
    const id = swatchValue(e);
    if (id) hoverTimer = window.setTimeout(() => warm(id), 200);
  });
  form.addEventListener('pointerout', () => clearTimeout(hoverTimer));
  // The sheet's swatches are lazy; queue them once the page is idle so it opens painted.
  if (picker) whenIdle(() => loadNow(picker));

  // Background sheet (phones). From md up the same element shows inline and these
  // never run, because the open button is hidden there.
  if (picker) {
    root.querySelector('[data-bg-open]')?.addEventListener('click', () => {
      picker.showModal();
      // Focus the current choice, not the first swatch, so a key press doesn't change it.
      const checked = picker.querySelector<HTMLInputElement>('input[name="background"]:checked');
      checked?.focus({ preventScroll: true });
      const scroller = picker.querySelector<HTMLElement>('[data-bg-scroll]');
      const label = checked?.closest('label');
      if (scroller && label) scroller.scrollTop = label.offsetTop - scroller.offsetTop - scroller.clientHeight / 2 + label.clientHeight / 2;
    });
    // Rotating a phone past md shows the picker inline; don't leave a modal behind.
    matchMedia('(min-width: 48rem)').addEventListener('change', (e) => {
      if (e.matches && picker.open) picker.close();
    });
    root.querySelector('[data-bg-done]')?.addEventListener('click', () => picker.close());
    // A tap on the scrim (the dialog box itself, outside its content) closes it.
    picker.addEventListener('click', (e) => {
      if (e.target !== picker) return;
      const r = picker.getBoundingClientRect();
      if (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right) picker.close();
    });
  }
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    render();
    if (!current) {
      // Quiet: say it under the first open field and put the cursor there.
      if (quiet) {
        // The side whose words have a problem (written under it by render), else the
        // first open field with a note that words are needed.
        const flagged = SIDES.find((side) => root.querySelector(`[data-warn="${side}"]`)?.textContent);
        const input = flagged ? (field(`text-${flagged}`) as HTMLInputElement) : firstOpenInput();
        if (!flagged) {
          const warn = root.querySelector<HTMLElement>(`[data-warn="${input.id.replace('text-', '')}"]`);
          if (warn) warn.textContent = 'Add your words to at least one side.';
        }
        input.focus();
      }
      return;
    }
    // Quantity is set in the cart; adding here is one tap.
    addToCart(config.handle, current, 1);
    track('add_to_cart', { d: snapshot() === original ? 'as_designed' : 'customized' });
    dropDraft();
    status.dataset.kind = 'added';
    status.textContent = 'Added to your cart.';
    // The shopper stays on this screen; the next step is the cart and checkout.
    if (addedLink) {
      addedLink.hidden = false;
      addButton.hidden = true;
      addedLink.focus();
    }
  });

  // Words left here earlier come back, quietly (Justin, 2026-12-10: it should just
  // happen). The preview redraws from them at once.
  const restored = restoreDraft();
  restoring = false;
  syncSides(true);
  if (restored) render();
  // The server drew the preset with the print renderer's metrics; redraw once the
  // fonts are in so later edits and the first frame agree.
  void fontsReady().then(render);
}
