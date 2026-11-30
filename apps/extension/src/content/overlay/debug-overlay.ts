// UI_DESIGN §8.2 / phase_ui_panel.md U.30 — optional debug redaction overlay.
// Mirrors TargetOutline's privacy & CSP guarantees: closed shadow root on <html> outside <body>,
// CSSOM-only styles, pointer-events: none, cleared before every extract and capture.

import type { DebugOverlayBox } from '../../shared/messages';

export const DEBUG_OVERLAY_HOST_TAG = 'aegis-debug-overlay';

function setStyles(el: HTMLElement, styles: Record<string, string>): void {
  for (const [name, value] of Object.entries(styles)) el.style.setProperty(name, value, 'important');
}

export class DebugOverlay {
  private host: HTMLElement | null = null;

  constructor(private readonly doc: Document = document) {}

  get isShown(): boolean {
    return this.host !== null;
  }

  show(boxes: readonly DebugOverlayBox[]): void {
    this.clear();
    if (boxes.length === 0) return;

    const doc = this.doc;
    const host = doc.createElement(DEBUG_OVERLAY_HOST_TAG);
    host.setAttribute('aria-hidden', 'true');
    setStyles(host, {
      all: 'initial',
      position: 'fixed',
      inset: '0',
      'pointer-events': 'none',
      'z-index': '2147483646',
      overflow: 'visible',
    });
    const root = host.attachShadow({ mode: 'closed' });

    for (const item of boxes) {
      const [x, y, w, h] = item.box;
      if (w <= 0 || h <= 0) continue;

      const boxEl = doc.createElement('div');
      const isRedacted = item.kind === 'redacted';
      setStyles(boxEl, {
        position: 'fixed',
        left: `${x}px`,
        top: `${y}px`,
        width: `${w}px`,
        height: `${h}px`,
        'box-sizing': 'border-box',
        'border-radius': '4px',
        'pointer-events': 'none',
        border: isRedacted ? '1.5px solid #475569' : '1.5px dashed #667085',
        background: isRedacted
          ? 'rgba(71, 85, 105, 0.22)'
          : 'repeating-linear-gradient(45deg, rgba(102, 112, 133, 0.2) 0 4px, transparent 4px 10px)',
      });

      if (item.label) {
        const badge = doc.createElement('div');
        badge.textContent = item.label;
        setStyles(badge, {
          position: 'absolute',
          left: '0',
          top: '-18px',
          padding: '1px 5px',
          'border-radius': '3px',
          background: isRedacted ? '#1e293b' : '#475569',
          color: '#f8fafc',
          font: '600 10px/14px ui-monospace, monospace',
          'white-space': 'nowrap',
          'pointer-events': 'none',
        });
        boxEl.append(badge);
      }

      root.append(boxEl);
    }

    doc.documentElement.append(host);
    this.host = host;
  }

  clear(): void {
    if (!this.host) return;
    this.host.remove();
    this.host = null;
  }
}

