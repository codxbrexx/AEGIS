// UI_DESIGN §8.1 / phase_ui_panel.md §5.6 (U7) — the on-page outline around the target of an action
// awaiting the user's confirmation. Design choices, each load-bearing:
//
//  - CLOSED shadow root on a dedicated host element, so page scripts cannot read or restyle it and
//    page CSS cannot reach inside.
//  - The host is appended to <html>, OUTSIDE <body>. The screen-graph extractor, the text-run
//    extractor and the MutationObserver all work on <body>, so the outline can never become a node,
//    never be read as page text, and never trigger a re-observation of its own.
//  - `pointer-events: none` on the host and everything in it: `elementFromPoint` (the pre-flight hit
//    test) skips it, and it can never intercept a click.
//  - Styles are set through the CSSOM (`el.style`), not an inline <style> element or a style
//    attribute, which a strict page CSP may block. The pulse uses the Web Animations API and is
//    skipped under `prefers-reduced-motion`.
//  - The label is fixed copy chosen by verb. No text from the host or the page is ever shown.

import type { OverlayVerb } from '../../shared/messages';

export const OVERLAY_HOST_TAG = 'aegis-overlay';

const LABELS: Record<OverlayVerb, string> = {
  click: 'AEGIS wants to click this',
  type: 'AEGIS wants to type here',
  select: 'AEGIS wants to choose here',
  scroll: 'AEGIS wants to scroll here',
};

const WARN = '#b45309'; // --warn (light); white label text on it is 5.0:1
const OFFSET = 4;
const STROKE = 2;
const POINT_RADIUS = 12;

type Target = Element | { x: number; y: number };

function setStyles(el: HTMLElement, styles: Record<string, string>): void {
  for (const [name, value] of Object.entries(styles)) el.style.setProperty(name, value, 'important');
}

export class TargetOutline {
  private host: HTMLElement | null = null;
  private box: HTMLElement | null = null;
  private label: HTMLElement | null = null;
  private target: Target | null = null;
  private frame = 0;
  private animation: Animation | null = null;

  constructor(private readonly doc: Document = document) {}

  get isShown(): boolean {
    return this.host !== null;
  }

  show(target: Target, verb: OverlayVerb): void {
    this.clear();
    const doc = this.doc;
    const host = doc.createElement(OVERLAY_HOST_TAG);
    host.setAttribute('aria-hidden', 'true');
    setStyles(host, { all: 'initial', position: 'fixed', inset: '0', 'pointer-events': 'none', 'z-index': '2147483647', overflow: 'visible' });
    const root = host.attachShadow({ mode: 'closed' });

    const box = doc.createElement('div');
    setStyles(box, {
      position: 'fixed',
      'box-sizing': 'border-box',
      border: `${STROKE}px solid ${WARN}`,
      'border-radius': target instanceof Element ? '6px' : '50%',
      'box-shadow': '0 0 0 1px #ffffff',
      'pointer-events': 'none',
    });
    const label = doc.createElement('div');
    label.textContent = LABELS[verb];
    setStyles(label, {
      position: 'fixed',
      padding: '2px 6px',
      'border-radius': '4px',
      background: WARN,
      color: '#ffffff',
      font: '600 12px/16px system-ui, sans-serif',
      'white-space': 'nowrap',
      'pointer-events': 'none',
    });
    root.append(box, label);
    doc.documentElement.append(host);

    this.host = host;
    this.box = box;
    this.label = label;
    this.target = target;
    this.place();

    const view = doc.defaultView;
    view?.addEventListener('scroll', this.schedule, { capture: true, passive: true });
    view?.addEventListener('resize', this.schedule, { passive: true });
    const reduce = view?.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? true;
    if (!reduce && typeof box.animate === 'function') {
      this.animation = box.animate([{ opacity: 1 }, { opacity: 0.6 }, { opacity: 1 }], { duration: 1500, iterations: Infinity });
    }
  }

  clear(): void {
    if (!this.host) return;
    const view = this.doc.defaultView;
    view?.removeEventListener('scroll', this.schedule, { capture: true });
    view?.removeEventListener('resize', this.schedule);
    if (this.frame) view?.cancelAnimationFrame?.(this.frame);
    this.animation?.cancel();
    this.host.remove();
    this.host = this.box = this.label = this.target = this.animation = null;
    this.frame = 0;
  }

  private schedule = (): void => {
    const view = this.doc.defaultView;
    if (!view || this.frame) return;
    this.frame = view.requestAnimationFrame(() => {
      this.frame = 0;
      this.place();
    });
  };

  /** Follows the target as the page scrolls or resizes. A point target is in viewport coordinates
   * already (that is how `click_point` is dispatched), so it does not move. */
  private place(): void {
    if (!this.box || !this.label || !this.target) return;
    const rect =
      this.target instanceof Element
        ? this.target.getBoundingClientRect()
        : { left: this.target.x - POINT_RADIUS, top: this.target.y - POINT_RADIUS, width: POINT_RADIUS * 2, height: POINT_RADIUS * 2 };
    const pad = this.target instanceof Element ? OFFSET + STROKE : 0;
    const left = rect.left - pad;
    const top = rect.top - pad;
    setStyles(this.box, { left: `${left}px`, top: `${top}px`, width: `${rect.width + pad * 2}px`, height: `${rect.height + pad * 2}px` });
    // Above the box when there is room, otherwise below it.
    const labelTop = top >= 24 ? top - 22 : top + rect.height + pad * 2 + 4;
    setStyles(this.label, { left: `${Math.max(4, left)}px`, top: `${labelTop}px` });
  }
}
