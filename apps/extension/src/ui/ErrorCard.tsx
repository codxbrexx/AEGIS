// UI_DESIGN §7.8 / §12 — one sentence, the reason code (small, mono, after the sentence), and at
// most one action. The catalogue is a typed map so a new stop code without copy is easy to spot in
// review, and an unknown code still gets a card ("Something went wrong" + the code), never a blank.
//
// Codes come from the session's `stopped` reasons (`SessionStopReason`) and from `main.tsx`'s own
// failures (NO_ACTIVE_TAB, GATEWAY_UNREACHABLE, and `null` when the page connection drops).
//
// Deviations from UI_DESIGN §12, each because the spec's wording would promise something the code
// does not do [A] (U6, 2026-11-17):
//  - CAPTCHA_DETECTED: the spec's "Continue" button would resume the task. There is no resume path:
//    the session has already stopped. The card says to run the task again, and its button does that.
//  - BUDGET_EXHAUSTED: the spec says "maximum number of steps", but in the code this code means the
//    re-observation budget after a failed action ran out (`controller/reconcile.ts`). The step limit
//    is STEPS_EXCEEDED, which gets the spec's sentence.
//  - SERVER_ERROR: the event carries no HTTP status, so the card cannot add "the HTTP meaning". It
//    says what is known: the server did not answer the step.
//  - Target-changed and refused-fill codes are "step outcome" in the spec. Until re-observing after a
//    failed action is built, they end the task (session.ts `actOnPlan`), so they need a card.

import { Button } from './primitives/Button';
import { Card } from './primitives/Card';

export type ErrorActionKind = 'retry' | 'settings' | 'reload' | 'new-task';

export interface ErrorEntry {
  message: string;
  hint?: string;
  action?: { kind: ErrorActionKind; label: string };
  /** Info-level codes describe something the task recovered from. They belong in the step outcome
   * (U10), not in an error card (UI_DESIGN §12, last line). */
  level: 'error' | 'info';
  /** `neutral` for outcomes the user chose (declining a confirmation is not a failure). */
  tone?: 'danger' | 'neutral';
}

const RETRY = { kind: 'retry', label: 'Retry' } as const;
const RUN_AGAIN = { kind: 'retry', label: 'Run again' } as const;
const SETTINGS = { kind: 'settings', label: 'Open settings' } as const;
const NEW_TASK = { kind: 'new-task', label: 'New task' } as const;

const TARGET_CHANGED: ErrorEntry = { message: 'The target on the page changed before AEGIS could act.', level: 'error' };
const REFUSED_FILL: ErrorEntry = { message: "AEGIS refused to fill a value here because it didn't match where it came from.", level: 'error' };
const PAGE_UNSTABLE: ErrorEntry = { message: 'The page kept changing while AEGIS was reading it.', action: RETRY, level: 'error' };
const RECOVERY_EXHAUSTED: ErrorEntry = { message: 'Stopped after too many attempts to recover from a failed action.', action: NEW_TASK, level: 'error' };

export const ERROR_CATALOGUE: Readonly<Record<string, ErrorEntry>> = {
  NO_ACTIVE_TAB: { message: 'Open a web page first, then run the task.', level: 'error' },
  PERMISSION_DENIED: { message: 'AEGIS needs access to this site.', action: { kind: 'retry', label: 'Grant access' }, level: 'error' },
  GATEWAY_UNREACHABLE: { message: "Can't reach the AEGIS server.", hint: 'Check the server URL in Settings.', action: SETTINGS, level: 'error' },
  SERVER_ERROR: {
    message: "The server didn't answer this step.",
    hint: 'It may be down, or it returned an error. The prepared payload is still in Server saw.',
    action: RETRY,
    level: 'error',
  },
  SERVER_TIMEOUT: { message: 'The server took too long to answer.', action: RETRY, level: 'error' },
  SERVER_CALLS_EXCEEDED: { message: 'Stopped after too many server calls for one step.', action: NEW_TASK, level: 'error' },
  MODEL_LOAD_FAILED: { message: 'An on-device model failed to load or failed its checksum.', action: { kind: 'reload', label: 'Reload panel' }, level: 'error' },
  BACKEND_UNAVAILABLE: { message: 'Neither WebGPU nor WASM could start on this device.', action: SETTINGS, level: 'error' },
  PERCEPTION_TIMEOUT: { message: 'Image analysis took too long. Those areas were greyed out and not sent.', level: 'info' },
  CAPTURE_INCONSISTENT: PAGE_UNSTABLE,
  CAPTURES_EXCEEDED: PAGE_UNSTABLE,
  SETTLE_TIMEOUT: { message: "The page didn't settle after an action.", action: RETRY, level: 'error' },
  HOSTILE_DYNAMIC: { message: 'The page kept changing too fast for AEGIS to act safely.', action: RETRY, level: 'error' },
  STEPS_EXCEEDED: { message: 'Stopped after the maximum number of steps.', action: NEW_TASK, level: 'error' },
  WALL_CLOCK_EXCEEDED: { message: 'Stopped: the task ran past its time limit.', action: NEW_TASK, level: 'error' },
  BUDGET_EXHAUSTED: RECOVERY_EXHAUSTED,
  REPAIRS_EXCEEDED: RECOVERY_EXHAUSTED,
  LEASE_EXPIRED: { message: 'The plan was for an older view of the page. AEGIS looked again.', level: 'info' },
  CAPTCHA_DETECTED: { message: 'This page has a CAPTCHA. Please solve it yourself, then run the task again.', action: RUN_AGAIN, level: 'error' },
  REF_UNKNOWN: REFUSED_FILL,
  TYPE_MISMATCH: REFUSED_FILL,
  ORIGIN_MISMATCH: REFUSED_FILL,
  PRESENCE_ONLY: REFUSED_FILL,
  CONFIRM_DECLINED: { message: 'You declined the action. The task stopped.', level: 'error', tone: 'neutral' },
  NODE_UNRESOLVED: TARGET_CHANGED,
  HIT_TEST_FAILED: TARGET_CHANGED,
  DISABLED: TARGET_CHANGED,
  CONTAINER_MISMATCH: TARGET_CHANGED,
  NODE_VOLATILE: TARGET_CHANGED,
  BLOCKED: { message: 'A step was blocked before sending. Nothing was sent to the server.', level: 'error' },
  API_KEY_MISSING: { message: 'Add a free API key to start a task.', hint: 'Choose a model provider in Settings and save your key.', action: SETTINGS, level: 'error' },
  API_KEY_REJECTED: { message: 'Your model provider refused the saved API key.', hint: 'Open Settings to verify or replace your key.', action: SETTINGS, level: 'error' },
  DAILY_LIMIT_REACHED: { message: 'Today’s free requests on this provider are used up.', hint: 'Switch provider in Settings or run again tomorrow.', action: SETTINGS, level: 'error' },
  UNSUPPORTED_PAGE: { message: 'AEGIS only runs on regular web pages (http or https).', level: 'error' },
  PAGE_NOT_CONNECTED: { message: 'AEGIS could not connect to this page.', hint: 'Click the AEGIS toolbar icon on the page or reload it, then run again.', action: RUN_AGAIN, level: 'error' },
  GATEWAY_REJECTED_TOKEN: { message: 'The gateway rejected the access token.', hint: 'Check Gateway token in Settings.', action: SETTINGS, level: 'error' },
  PAGE_DISCONNECTED: { message: 'The connection to the page was closed while the task ran.', action: RUN_AGAIN, level: 'error' },
  VISION_UNAVAILABLE: { message: 'Local vision screening could not capture or verify the page.', action: RUN_AGAIN, level: 'error' },
  RECOVERY_EXHAUSTED,
  USER_DECLINED: { message: 'You declined the action. The task stopped.', level: 'error', tone: 'neutral' },
  NEEDS_USER: { message: 'The task stopped because it needs your input on the page.', action: RUN_AGAIN, level: 'error' },
  MODEL_STOPPED: { message: 'The model stopped the task.', level: 'error' },
  INTERNAL_ERROR: { message: 'Something unexpected went wrong inside the panel.', action: NEW_TASK, level: 'error' },
};

/** The content port dropped: the session named no cause [A]. */
const CONNECTION_LOST: ErrorEntry = {
  message: 'AEGIS lost its connection to the page.',
  hint: 'This happens when the page reloads or navigates away. Run the task again.',
  level: 'error',
};

const FALLBACK: ErrorEntry = { message: 'Something went wrong.', level: 'error' };

/** Exact code first, then the families §12 names by prefix (`SERVER_*`, `FACET_*`), then the
 * fallback. Never throws, never returns nothing. */
export function errorEntry(code: string | null): ErrorEntry {
  if (code === null) return CONNECTION_LOST;
  const exact = Object.hasOwn(ERROR_CATALOGUE, code) ? ERROR_CATALOGUE[code] : undefined;
  if (exact) return exact;
  if (code.startsWith('SERVER_')) return { message: 'The server returned an error.', action: RETRY, level: 'error' };
  if (code.startsWith('FACET_')) return TARGET_CHANGED;
  return FALLBACK;
}

export interface ErrorCardProps {
  code: string | null;
  detail?: string | null;
  onAction: (kind: ErrorActionKind) => void;
}

export function ErrorCard({ code, detail, onAction }: ErrorCardProps) {
  const entry = errorEntry(code);
  const neutral = entry.tone === 'neutral';
  return (
    <Card tone={neutral ? 'default' : 'danger'} role={neutral ? 'status' : 'alert'} class="a-error-card">
      <p class="a-card__title">{entry.message}</p>
      {(detail || entry.hint) && <p class="a-card__body a-text-sm">{detail ?? entry.hint}</p>}
      {code && (
        <p class="a-reason-code">
          Code <code>{code}</code>
        </p>
      )}
      {entry.action && (
        <div class="a-card__actions">
          <Button variant="secondary" onClick={() => onAction(entry.action!.kind)}>
            {entry.action.label}
          </Button>
        </div>
      )}
    </Card>
  );
}
