// design.md §9/§13.1 (T-3.32, FR-34, AC-9) — "the user (and judges) shall be able to see exactly
// what was sent for each step." Phase 3 shipped the raw-JSON expander only (no image existed
// yet); Phase 4 (T-4.22) adds the image pane — "the payload viewer now has two panes... on the
// left, the image the server received." Side-by-side is a two-column flex layout, not a
// dedicated image-diff widget — no image-comparison UI was built, only a plain `<img>` of the
// composed bytes, which already carries everything the milestone description asks to see.
//
// phase_ui_panel.md U1: classes instead of inline styles; the raw JSON's content
// (`JSON.stringify(payload, null, 2)`, UI_DESIGN §15's "no reformatting that changes content") is
// byte-for-byte unchanged — it is evidence, not decoration. The headline strip, step picker and
// full-width image are U5.

import { useState } from 'preact/hooks';
import type { SanitizedContext } from '@aegis/protocol';
import { Button } from './primitives/Button';

export interface PayloadViewerProps {
  payload: SanitizedContext;
}

export function PayloadViewer({ payload }: PayloadViewerProps) {
  const [expanded, setExpanded] = useState(false);
  const image = payload.image;

  return (
    <div class="a-payload">
      <Button variant="ghost" onClick={() => setExpanded((v) => !v)}>
        {expanded ? 'Hide' : 'Show'} exact bytes sent
      </Button>
      {expanded && (
        <div class="a-payload__panes">
          {image && (
            <div class="a-payload__image-wrap">
              <img src={`data:image/webp;base64,${image.data}`} alt="Sanitized image sent to the server" class="a-payload__image" />
              <div class="a-payload__legend">{image.legend}</div>
            </div>
          )}
          <pre class="a-payload__json">{JSON.stringify(payload, null, 2)}</pre>
        </div>
      )}
    </div>
  );
}
