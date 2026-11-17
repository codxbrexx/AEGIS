// @vitest-environment jsdom
// phase_ui_panel.md U6 (U.18–U.21): permission, error, guard-block, done and idle cards.
import { act } from 'preact/test-utils';
import { render } from 'preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SessionStopReason } from '../../src/host/session';
import { ensureHostPermission, requestHostPermission, type PermissionsApi } from '../../src/host/platform/capabilities';
import { DoneCard } from '../../src/ui/DoneCard';
import { downloadJson, ledgerFilename } from '../../src/ui/download';
import { ERROR_CATALOGUE, ErrorCard, errorEntry } from '../../src/ui/ErrorCard';
import { GuardBlockCard, guardSentence } from '../../src/ui/GuardBlockCard';
import { hostOf, PermissionCard } from '../../src/ui/PermissionCard';
import { lastTaskLine, StatusZone } from '../../src/ui/StatusZone';
import { initialModel, panelReducer, type PanelAction, type PanelModel } from '../../src/ui/store';
import { noopStatusActions } from './status-actions';

const mounted: HTMLDivElement[] = [];
afterEach(() => {
  for (const el of mounted.splice(0)) {
    render(null, el);
    el.remove();
  }
  vi.restoreAllMocks();
});
function mount(vnode: preact.ComponentChild): HTMLDivElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  mounted.push(el);
  act(() => render(vnode, el));
  return el;
}
const click = (el: Element | null | undefined) => act(() => void (el as HTMLElement).click());
const button = (root: Element, text: string) => [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
const run = (model: PanelModel, ...actions: PanelAction[]) => actions.reduce(panelReducer, model);

// ---------------------------------------------------------------------------------------------
// U.19 — error catalogue
// ---------------------------------------------------------------------------------------------

// Every reason the session can stop with. `satisfies Record<SessionStopReason, …>` makes adding a
// new stop code without listing it here a compile error, so the catalogue cannot silently fall
// behind the session.
const STOP_REASONS = Object.keys({
  STEPS_EXCEEDED: 1, SERVER_CALLS_EXCEEDED: 1, REPAIRS_EXCEEDED: 1, CAPTURES_EXCEEDED: 1, SETTLE_TIMEOUT: 1, SERVER_TIMEOUT: 1,
  WALL_CLOCK_EXCEEDED: 1, BUDGET_EXHAUSTED: 1, HOSTILE_DYNAMIC: 1, CAPTCHA_DETECTED: 1, BLOCKED: 1, SERVER_ERROR: 1, CANCELLED: 1,
  CONFIRM_DECLINED: 1, REF_UNKNOWN: 1, TYPE_MISMATCH: 1, ORIGIN_MISMATCH: 1, PRESENCE_ONLY: 1, NODE_UNRESOLVED: 1, FACET_ROLE: 1,
  FACET_NAME: 1, HIT_TEST_FAILED: 1, DISABLED: 1, CONTAINER_MISMATCH: 1, LEASE_EXPIRED: 1, NODE_VOLATILE: 1,
} satisfies Record<SessionStopReason, 1>);

// UI_DESIGN §12, row by row (the `*` families as one example each), with the action it names.
const SPEC_ROWS: Array<[code: string, action: string | null]> = [
  ['NO_ACTIVE_TAB', null],
  ['PERMISSION_DENIED', 'retry'],
  ['GATEWAY_UNREACHABLE', 'settings'],
  ['SERVER_500', 'retry'],
  ['MODEL_LOAD_FAILED', 'reload'],
  ['BACKEND_UNAVAILABLE', 'settings'],
  ['PERCEPTION_TIMEOUT', null],
  ['CAPTURE_INCONSISTENT', 'retry'],
  ['BUDGET_EXHAUSTED', 'new-task'],
  ['LEASE_EXPIRED', null],
  ['CAPTCHA_DETECTED', 'retry'],
  ['REF_UNKNOWN', null],
  ['TYPE_MISMATCH', null],
  ['ORIGIN_MISMATCH', null],
  ['PRESENCE_ONLY', null],
  ['CONFIRM_DECLINED', null],
  ['NODE_UNRESOLVED', null],
  ['FACET_SOMETHING', null],
  ['HIT_TEST_FAILED', null],
  ['DISABLED', null],
];

describe('error catalogue (U.19)', () => {
  it.each(SPEC_ROWS)('%s maps to a sentence and the action UI_DESIGN §12 names', (code, action) => {
    const entry = errorEntry(code);
    expect(entry.message).not.toBe('Something went wrong.');
    expect(entry.message.length).toBeGreaterThan(10);
    expect(entry.action?.kind ?? null).toBe(action);
  });

  it('every reason the session can stop with has its own entry (CANCELLED is quiet: it never shows a card)', () => {
    for (const code of STOP_REASONS.filter((c) => c !== 'CANCELLED')) {
      expect(errorEntry(code).message, code).not.toBe('Something went wrong.');
    }
    expect(Object.hasOwn(ERROR_CATALOGUE, 'CANCELLED')).toBe(false);
    // CANCELLED returns to idle without a card (reducer).
    expect(run(initialModel(), { type: 'session', event: { type: 'stopped', reason: 'CANCELLED' } }).panelState).toBe('idle');
  });

  it('an unknown code falls back to "Something went wrong" and still shows the code', () => {
    const el = mount(<ErrorCard code="WHO_KNOWS" onAction={() => {}} />);
    expect(el.textContent).toContain('Something went wrong.');
    expect(el.querySelector('code')?.textContent).toBe('WHO_KNOWS');
  });

  it('inherited object keys are not catalogue entries', () => {
    expect(errorEntry('toString').message).toBe('Something went wrong.');
    expect(errorEntry('constructor').message).toBe('Something went wrong.');
  });

  it('a failure with no code (page connection dropped) gets its own sentence and no code line', () => {
    const el = mount(<ErrorCard code={null} onAction={() => {}} />);
    expect(el.textContent).toContain('lost its connection to the page');
    expect(el.querySelector('code')).toBeNull();
  });

  it('info-level codes are flagged so they go to the step outcome, not a card', () => {
    expect(errorEntry('PERCEPTION_TIMEOUT').level).toBe('info');
    expect(errorEntry('LEASE_EXPIRED').level).toBe('info');
    expect(errorEntry('SERVER_ERROR').level).toBe('error');
  });

  it('the sentence comes first, the code after it in mono', () => {
    const el = mount(<ErrorCard code="GATEWAY_UNREACHABLE" onAction={() => {}} />);
    const text = el.textContent!;
    expect(text.indexOf("Can't reach the AEGIS server.")).toBeLessThan(text.indexOf('GATEWAY_UNREACHABLE'));
    expect(el.querySelector('.a-reason-code code')?.textContent).toBe('GATEWAY_UNREACHABLE');
    expect(el.querySelector('[role="alert"]')).not.toBeNull();
  });

  it('declining is the user’s choice: a neutral status card, not an alert', () => {
    const el = mount(<ErrorCard code="CONFIRM_DECLINED" onAction={() => {}} />);
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(el.querySelector('[role="status"]')).not.toBeNull();
    expect(el.querySelector('.a-card--danger')).toBeNull();
  });

  it('each action kind reaches the right handler through the status zone', () => {
    const calls: string[] = [];
    const actions = noopStatusActions({
      onRunAgain: () => calls.push('run-again'),
      onOpenSettings: () => calls.push('settings'),
      onReloadPanel: () => calls.push('reload'),
      onNewTask: () => calls.push('new-task'),
    });
    const cases: Array<[string, string, string]> = [
      ['SERVER_ERROR', 'Retry', 'run-again'],
      ['GATEWAY_UNREACHABLE', 'Open settings', 'settings'],
      ['MODEL_LOAD_FAILED', 'Reload panel', 'reload'],
      ['STEPS_EXCEEDED', 'New task', 'new-task'],
      ['CAPTCHA_DETECTED', 'Run again', 'run-again'],
    ];
    for (const [code, label, expected] of cases) {
      const el = mount(<StatusZone model={run(initialModel(), { type: 'failed', code })} slot="flow" actions={actions} />);
      click(button(el, label));
      expect(calls.at(-1), code).toBe(expected);
    }
    expect(calls).toHaveLength(cases.length);
  });

  it('a code with no action renders no button', () => {
    expect(mount(<ErrorCard code="NO_ACTIVE_TAB" onAction={() => {}} />).querySelector('button')).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
// U.18 — permission card
// ---------------------------------------------------------------------------------------------

describe('permission card (U.18)', () => {
  it('hostOf drops scheme, path and query; keeps a port', () => {
    expect(hostOf('https://example.gov.in')).toBe('example.gov.in');
    expect(hostOf('http://localhost:5600')).toBe('localhost:5600');
    expect(hostOf('https://a.test/private/path?token=SECRET')).toBe('a.test');
    expect(hostOf('not a url')).toBe('not a url');
  });

  it('shows the host only, never the scheme', () => {
    const el = mount(<PermissionCard origin="https://example.gov.in" refused={false} onGrant={() => {}} onCancel={() => {}} />);
    expect(el.textContent).toContain('example.gov.in');
    expect(el.textContent).not.toContain('https://');
    expect(el.textContent).toContain('AEGIS needs access to this site');
  });

  it('Grant and Cancel call their handlers; a refusal shows the sentence and keeps the button', () => {
    const onGrant = vi.fn();
    const onCancel = vi.fn();
    const el = mount(<PermissionCard origin="https://a.test" refused onGrant={onGrant} onCancel={onCancel} />);
    expect(el.querySelector('[role="alert"]')?.textContent).toBe("Access not granted. AEGIS can't run on this site.");
    click(button(el, 'Grant access to this site'));
    click(button(el, 'Cancel'));
    expect(onGrant).toHaveBeenCalledOnce();
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it('requestHostPermission asks synchronously, inside the click; ensureHostPermission does not', () => {
    // Firefox only shows the prompt when request() runs inside the user-input handler. An awaited
    // contains() first moves it out.
    const perms = (): PermissionsApi & { requested: number } => {
      const api = {
        requested: 0,
        contains: () => Promise.resolve(false),
        request: () => {
          api.requested += 1;
          return Promise.resolve(true);
        },
      };
      return api;
    };
    const direct = perms();
    void requestHostPermission(direct, 'https://a.test');
    expect(direct.requested).toBe(1);

    const viaEnsure = perms();
    void ensureHostPermission(viaEnsure, 'https://a.test');
    expect(viaEnsure.requested).toBe(0); // not yet: it is behind an await
  });

  it('requests exactly the origin’s match pattern', async () => {
    const request = vi.fn().mockResolvedValue(true);
    await requestHostPermission({ contains: vi.fn(), request }, 'https://a.test');
    expect(request).toHaveBeenCalledWith({ origins: ['https://a.test/*'] });
  });

  it('the status zone wires the card to grant and cancel', () => {
    const onGrantAccess = vi.fn();
    const onCancelPermission = vi.fn();
    const model = run(initialModel(), { type: 'permission_needed', origin: 'https://a.test' });
    const el = mount(<StatusZone model={model} slot="flow" actions={noopStatusActions({ onGrantAccess, onCancelPermission })} />);
    click(button(el, 'Grant access to this site'));
    click(button(el, 'Cancel'));
    expect(onGrantAccess).toHaveBeenCalledOnce();
    expect(onCancelPermission).toHaveBeenCalledOnce();
  });
});

// ---------------------------------------------------------------------------------------------
// U.20 — guard-block card
// ---------------------------------------------------------------------------------------------

describe('guard-block card (U.20)', () => {
  it.each([
    ['SCHEMA', undefined, 'The outgoing request had an unexpected shape.'],
    ['ID_SHAPE', undefined, 'The outgoing request contained an identifier in an unexpected form.'],
    ['VAULT_LEAK', 'AADHAAR', 'A raw AADHAAR value was found in the outgoing request.'],
    ['VAULT_LEAK', undefined, 'A raw value that AEGIS had sealed was found in the outgoing request.'],
    ['PATTERN', 'PAN', 'Something that looks like PAN was found in the outgoing request.'],
    ['CANARY', undefined, 'A test canary value was found in the outgoing request.'],
    ['SOMETHING_NEW', undefined, 'The outgoing request failed a privacy check.'],
  ])('%s (%s): its own sentence', (rule, entity, sentence) => {
    expect(guardSentence(rule, entity)).toBe(sentence);
  });

  it('shows the sentence, rule, entity and the guard’s own count, and says nothing was sent', () => {
    const model = run(initialModel(), { type: 'session', event: { type: 'guard_blocked', rule: 'PATTERN', entity: 'PAN', count: 3 } });
    const el = mount(<StatusZone model={model} slot="pinned" actions={noopStatusActions()} />);
    expect(el.textContent).toContain('Something that looks like PAN was found');
    const codes = [...el.querySelectorAll('.a-reason-code code')].map((c) => c.textContent);
    expect(codes).toEqual(['PATTERN', 'PAN', '3']);
    expect(el.textContent).toContain('Nothing was sent to the server.');
  });

  it('View blocked payload, Run again and Dismiss reach their handlers', () => {
    const onViewBlocked = vi.fn();
    const onRunAgain = vi.fn();
    const onDismissGuard = vi.fn();
    const model = run(initialModel(), { type: 'session', event: { type: 'guard_blocked', rule: 'VAULT_LEAK', count: 1 } });
    const el = mount(<StatusZone model={model} slot="pinned" actions={noopStatusActions({ onViewBlocked, onRunAgain, onDismissGuard })} />);
    click(button(el, 'View blocked payload'));
    click(button(el, 'Run again'));
    click(button(el, 'Dismiss'));
    expect(onViewBlocked).toHaveBeenCalledOnce();
    expect(onRunAgain).toHaveBeenCalledOnce();
    expect(onDismissGuard).toHaveBeenCalledOnce();
  });

  it('the card itself offers no way to see the blocked bytes', () => {
    const el = mount(<GuardBlockCard rule="VAULT_LEAK" count={1} onViewBlocked={() => {}} onRunAgain={() => {}} onDismiss={() => {}} />);
    expect(el.querySelector('pre')).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
// U.21 — done card, ledger export, idle line
// ---------------------------------------------------------------------------------------------

describe('done card (U.21)', () => {
  const doneCard = (over: Partial<Parameters<typeof DoneCard>[0]> = {}) =>
    mount(<DoneCard steps={6} durationMs={7400} kept={['⟪AADHAAR#2⟫', '⟪PASSWORD#1⟫', '⟪FACE#1⟫']} unredacted={[]} onExportLedger={() => {}} onNewTask={() => {}} {...over} />);

  it('headline: steps and total time; singular for one step', () => {
    expect(doneCard().querySelector('.a-card__title')?.textContent).toBe('Task done · 6 steps · 7.4 s');
    expect(doneCard({ steps: 1, durationMs: 842 }).querySelector('.a-card__title')?.textContent).toBe('Task done · 1 step · 842 ms');
    expect(doneCard({ durationMs: null }).querySelector('.a-card__title')?.textContent).toBe('Task done · 6 steps');
  });

  it('every kept ref is a sealed chip', () => {
    const el = doneCard();
    expect(el.textContent).toContain('3 values stayed on this device:');
    const chips = [...el.querySelectorAll('.a-done__refs .a-chip--sealed')].map((c) => c.textContent);
    expect(chips).toEqual(['AADHAAR #2', 'PASSWORD #1', 'FACE #1']);
  });

  it('an un-redacted ref is listed apart, as plain text, with the "may" wording, never as a sealed chip', () => {
    const el = doneCard({ kept: ['⟪AADHAAR#2⟫'], unredacted: ['⟪EMAIL#1⟫'] });
    expect(el.textContent).toContain('1 value stayed on this device:');
    expect([...el.querySelectorAll('.a-chip--sealed')].map((c) => c.textContent)).toEqual(['AADHAAR #2']);
    expect(el.textContent).toContain('You un-redacted ⟪EMAIL#1⟫: it may have been sent in clear');
  });

  it('nothing sealed: says so instead of an empty list', () => {
    const el = doneCard({ kept: [] });
    expect(el.textContent).toContain('No values were sealed during this task.');
    expect(el.querySelector('.a-done__refs')).toBeNull();
  });

  it('Export ledger and New task call their handlers', () => {
    const onExportLedger = vi.fn();
    const onNewTask = vi.fn();
    const el = doneCard({ onExportLedger, onNewTask });
    click(button(el, 'Export ledger'));
    click(button(el, 'New task'));
    expect(onExportLedger).toHaveBeenCalledOnce();
    expect(onNewTask).toHaveBeenCalledOnce();
  });

  it('the status zone builds it from the reducer: ledger refs minus un-redacted, wall time', () => {
    const model = run(
      initialModel(),
      { type: 'task_started', at: 1000 },
      { type: 'unredacted', ref: '⟪EMAIL#2⟫' },
      { type: 'session', event: { type: 'done' }, ledgerRefs: ['⟪AADHAAR#1⟫', '⟪EMAIL#2⟫'], at: 3500 },
    );
    const el = mount(<StatusZone model={model} slot="flow" actions={noopStatusActions()} />);
    expect(el.querySelector('.a-card__title')?.textContent).toBe('Task done · 0 steps · 2.5 s');
    expect([...el.querySelectorAll('.a-chip--sealed')].map((c) => c.textContent)).toEqual(['AADHAAR #1']);
    expect(el.textContent).toContain('You un-redacted ⟪EMAIL#2⟫');
  });
});

describe('ledger download (U.21)', () => {
  it('file name: aegis-ledger-<timestamp>.json, no colons', () => {
    expect(ledgerFilename(new Date('2026-11-17T09:30:05.123Z'))).toBe('aegis-ledger-2026-11-17T09-30-05Z.json');
  });

  it('saves exactly JSON.stringify(data, null, 2) through a Blob URL, then removes the link', async () => {
    let saved: Blob | undefined;
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      saved = blob as Blob;
      return 'blob:test';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const data = [{ stepId: 's-1', guardVerdict: { ok: true } }];
    downloadJson('aegis-ledger-x.json', data);
    expect(await saved!.text()).toBe(JSON.stringify(data, null, 2));
    expect(saved!.type).toBe('application/json');
    const clicked = click.mock.contexts[0] as HTMLAnchorElement;
    expect(clicked.download).toBe('aegis-ledger-x.json');
    expect(clicked.href).toBe('blob:test');
    expect(document.querySelector('a[download]')).toBeNull();
  });
});

describe('idle card (UI_DESIGN §6.1)', () => {
  it('shows the hint, and after New task the previous run on one line', () => {
    const done = run(initialModel(), { type: 'task_started', at: 0 }, { type: 'session', event: { type: 'done' }, ledgerRefs: ['⟪A#1⟫', '⟪B#2⟫', '⟪C#3⟫'], at: 7400 });
    const idle = run(done, { type: 'new_task' });
    const el = mount(<StatusZone model={idle} slot="flow" actions={noopStatusActions()} />);
    expect(el.textContent).toContain('Ready. Open the page you want AEGIS to work on');
    expect(el.querySelector('.a-idle__last')?.textContent).toBe('Last task: done in 0 steps · 7.4 s · 3 values stayed on this device');
  });

  it('lastTaskLine wording', () => {
    expect(lastTaskLine({ steps: 1, durationMs: null, kept: 1 })).toBe('Last task: done in 1 step · 1 value stayed on this device');
  });

  it('a fresh panel shows no last-task line', () => {
    expect(mount(<StatusZone model={initialModel()} slot="flow" actions={noopStatusActions()} />).querySelector('.a-idle__last')).toBeNull();
  });
});
