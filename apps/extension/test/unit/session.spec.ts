// @vitest-environment jsdom
import { verhoeffGenerate } from '@aegis/recognizers';
import { describe, expect, it, vi } from 'vitest';
import { ContentPortClient, type HostPort } from '../../src/host/port';
import { Session, type SessionEvent } from '../../src/host/session';
import type { PerceptionClient } from '../../src/host/perception-client/client';
import type { WireScreenNode } from '../../src/shared/messages';

class ScriptedPort implements HostPort {
  sent: unknown[] = [];
  private messageListeners: Array<(m: unknown) => void> = [];
  onMessage = { addListener: (cb: (m: unknown) => void) => this.messageListeners.push(cb) };
  onDisconnect = { addListener: () => {} };

  constructor(private readonly respond: (sent: unknown, emit: (message: unknown) => void) => void) {}

  postMessage(message: unknown): void {
    this.sent.push(message);
    queueMicrotask(() => this.respond(message, (m) => this.emit(m)));
  }

  emit(message: unknown): void {
    for (const cb of this.messageListeners) cb(message);
  }
}

const NODE: WireScreenNode = {
  id: 'n-1',
  frame: 'f-0',
  role: 'button',
  name: 'Sign in',
  box: [0, 0, 100, 30],
  z: 0,
  state: { focused: false, disabled: false, readonly: false, required: false, hasValue: false, valueLen: 0, occluded: false, volatile: false },
  affordances: ['click'],
  container: 'root',
  textRuns: [],
};

function buildSession(
  sendToGateway: (payload: unknown, signal: AbortSignal) => Promise<unknown>,
  respond: (sent: unknown, emit: (message: unknown) => void) => void,
  overrides: Partial<ConstructorParameters<typeof Session>[0]> = {},
): { session: Session; events: SessionEvent[]; port: ScriptedPort } {
  const port = new ScriptedPort(respond);
  const events: SessionEvent[] = [];
  // Forward reference: the handlers below must close over `session` before it exists, since
  // `ContentPortClient` needs its handlers at construction time but `Session` needs the
  // constructed `ContentPortClient`. `session` is assigned exactly once, right after.
  // eslint-disable-next-line prefer-const
  let session!: Session;
  const contentPort = new ContentPortClient(port, {
    onGraph: (m) => session.onGraph(m),
    onActionResult: (m) => session.onActionResult(m.actionId, m.ok, m.reason),
  });
  session = new Session({
    contentPort,
    sendToGateway,
    guardOrigin: 'http://localhost:5600',
    pageCategory: 'unknown',
    pageTitle: 'Test fixture',
    onEvent: (e) => events.push(e),
    ...overrides,
  });
  return { session, events, port };
}

function graphResponder(sent: unknown, emit: (m: unknown) => void): void {
  const msg = sent as { type: string; actionId?: string };
  if (msg.type === 'extract') {
    emit({ type: 'graph', frame: 'f-0', nodes: [NODE], removed: [], textRuns: [], privacyEpoch: 0, reason: 'initial', hostileDynamic: false });
  }
  if (msg.type === 'dispatch-action') {
    emit({ type: 'action-result', actionId: msg.actionId, ok: true });
    emit({ type: 'settled', actionId: msg.actionId });
  }
}

describe('Session — golden path (phase_2_spine.md §10 milestone)', () => {
  it('reaches DONE and emits a done event when the plan says done', async () => {
    const sendToGateway = vi.fn().mockResolvedValue({
      step_id: 's-1',
      actions: [{ op: 'done', summary: 'Logged in' }],
    });
    const { session, events } = buildSession(sendToGateway, graphResponder);

    await session.start('log in');

    expect(session.getState()).toBe('DONE');
    expect(events.some((e) => e.type === 'done' && e.summary === 'Logged in')).toBe(true);
    expect(events.some((e) => e.type === 'step')).toBe(true);
  });

  it('dispatches a click action through the content port and records the step', async () => {
    const sendToGateway = vi
      .fn()
      .mockResolvedValueOnce({ step_id: 's-1', actions: [{ op: 'click', node: 'n-1' }] })
      .mockResolvedValueOnce({ step_id: 's-2', actions: [{ op: 'done' }] });
    const { session, events, port } = buildSession(sendToGateway, graphResponder);

    await session.start('click sign in');

    expect(session.getState()).toBe('DONE');
    expect(port.sent.some((m) => (m as { type?: string }).type === 'dispatch-action')).toBe(true);
    const steps = events.filter((e) => e.type === 'step');
    expect(steps).toHaveLength(2);
  });
});

describe('Session — sanitized preview survives a network failure (T-7.4, DR-2)', () => {
  it('emits sanitized_preview with the built context BEFORE sendToGateway is called, and it is the last thing emitted when the network call then fails', async () => {
    const sendToGateway = vi.fn().mockRejectedValue(new Error('network unreachable — airplane mode'));
    const { session, events } = buildSession(sendToGateway, graphResponder);

    await session.start('click sign in');

    // The preview must exist and must have been emitted before sendToGateway was ever invoked —
    // proving the sanitized context (detection + redaction, entirely local) was built and
    // guard-passed independently of whether the network call that follows it succeeds.
    const previewIndex = events.findIndex((e) => e.type === 'sanitized_preview');
    expect(previewIndex).toBeGreaterThanOrEqual(0);
    const preview = events[previewIndex] as Extract<SessionEvent, { type: 'sanitized_preview' }>;
    expect(preview.payload.nodes.length).toBeGreaterThan(0);

    // The preview is followed later by the 'stopped'/SERVER_ERROR event, never by a 'step' event
    // (the plan never validated — there was no plan) — so main.tsx's `lastPayload` state, once set
    // by 'sanitized_preview', is never subsequently cleared for this failed step.
    expect(events.slice(previewIndex + 1).some((e) => e.type === 'step')).toBe(false);

    // The session still ends up stopped with SERVER_ERROR — the fix doesn't paper over the
    // failure, it just keeps the already-built local privacy pipeline's output visible through it.
    expect(events.some((e) => e.type === 'stopped' && e.reason === 'SERVER_ERROR')).toBe(true);
  });
});

describe('Session — budgets (T-2.18 AC)', () => {
  it('stops with STEPS_EXCEEDED, distinct reason code, when the step budget is hit', async () => {
    const sendToGateway = vi.fn().mockResolvedValue({ step_id: 's-1', actions: [{ op: 'wait', ms: 1 }] });
    const { session, events } = buildSession(sendToGateway, graphResponder, {
      budgetLimits: { stepsPerTask: 1, serverCallsPerStep: 4, localRepairsPerAction: 2, capturesPerStep: 3, settleTimeoutMs: 1500, serverResponseTimeoutMs: 20_000, taskWallClockMs: 600_000 },
    });

    await session.start('loop forever');

    expect(session.getState()).toBe('STOPPED');
    expect(events).toContainEqual({ type: 'stopped', reason: 'STEPS_EXCEEDED' });
  });

  it('a schema-invalid plan is rejected and does not dispatch anything', async () => {
    const sendToGateway = vi.fn().mockResolvedValue({ not: 'a valid plan' });
    const { session, events, port } = buildSession(sendToGateway, graphResponder, {
      budgetLimits: { stepsPerTask: 1, serverCallsPerStep: 4, localRepairsPerAction: 2, capturesPerStep: 3, settleTimeoutMs: 1500, serverResponseTimeoutMs: 20_000, taskWallClockMs: 600_000 },
    });

    await session.start('do something');

    expect(port.sent.some((m) => (m as { type?: string }).type === 'dispatch-action')).toBe(false);
    expect(events.some((e) => e.type === 'step' && e.step.outcome === 'validation_failed')).toBe(true);
  });
});

describe('Session — cancellation (FR-3)', () => {
  it('cancel() transitions to CANCELLED and emits a stopped event', () => {
    const sendToGateway = vi.fn();
    const { session, events } = buildSession(sendToGateway, graphResponder);
    session.cancel();
    expect(session.getState()).toBe('CANCELLED');
    expect(events).toContainEqual({ type: 'stopped', reason: 'CANCELLED' });
  });
});

describe('Session — canary check (design.md §7.6 step 6, T-5.8, phase_5_measurement.md §16a)', () => {
  // Short enough to stay below packages/recognizers' generic high-entropy SECRET fallback
  // (24+ chars) — isolates guard step 6 rather than the independent pattern re-sweep, exactly
  // like test/unit/canary.spec.ts's SHORT_CANARY.
  const SHORT_CANARY = 'CANARYSHORT123';

  function canaryResponder(sent: unknown, emit: (m: unknown) => void): void {
    const msg = sent as { type: string; actionId?: string };
    if (msg.type === 'extract') {
      emit({
        type: 'graph',
        frame: 'f-0',
        nodes: [],
        removed: [],
        textRuns: [{ id: 't-1', box: [0, 0, 10, 10], text: SHORT_CANARY }],
        privacyEpoch: 0,
        reason: 'initial',
        hostileDynamic: false,
      });
    }
  }

  it('a harness-supplied canary blocks the step, never reaching sendToGateway', async () => {
    const sendToGateway = vi.fn().mockResolvedValue({ step_id: 's-1', actions: [{ op: 'wait', ms: 1 }] });
    const { session, events } = buildSession(sendToGateway, canaryResponder, { canaries: [SHORT_CANARY] });

    await session.start('report the page');

    expect(sendToGateway).not.toHaveBeenCalled();
    expect(events.some((e) => e.type === 'guard_blocked' && e.rule === 'CANARY')).toBe(true);
    expect(events).toContainEqual({ type: 'stopped', reason: 'BLOCKED' });
  });

  it('without a canary list (the production default), the same page is not blocked by step 6', async () => {
    const sendToGateway = vi.fn().mockResolvedValue({ step_id: 's-1', actions: [{ op: 'done', summary: 'ok' }] });
    const { session, events } = buildSession(sendToGateway, canaryResponder);

    await session.start('report the page');

    expect(events.some((e) => e.type === 'guard_blocked')).toBe(false);
    expect(session.getState()).toBe('DONE');
  });
});

// design.md §5.5, T-6.7 — "a mutation storm disables the image path and eventually stops with an
// explanation." The image-path-disabled half is exercised structurally (perceptionResult stays
// null exactly as it does with no `deps.perception` at all — see `run-step.ts`); this suite covers
// the observable half: the graceful stop after a sustained streak, and NOT stopping on a single
// hostile-dynamic reading.
describe('Session — hostile-dynamic mode (design.md §5.5, T-6.7)', () => {
  function hostileDynamicResponder(sent: unknown, emit: (m: unknown) => void): void {
    const msg = sent as { type: string; actionId?: string };
    if (msg.type === 'extract') {
      emit({ type: 'graph', frame: 'f-0', nodes: [NODE], removed: [], textRuns: [], privacyEpoch: 0, reason: 'initial', hostileDynamic: true });
    }
    if (msg.type === 'dispatch-action') {
      emit({ type: 'action-result', actionId: msg.actionId, ok: true });
      emit({ type: 'settled', actionId: msg.actionId });
    }
  }

  it('stops with HOSTILE_DYNAMIC after a sustained streak of hostile-dynamic steps, never reaching DONE', async () => {
    const sendToGateway = vi.fn().mockResolvedValue({ step_id: 's-x', actions: [{ op: 'click', node: 'n-1' }] });
    const { session, events } = buildSession(sendToGateway, hostileDynamicResponder);

    await session.start('click sign in');

    expect(session.getState()).toBe('STOPPED');
    expect(events).toContainEqual({ type: 'stopped', reason: 'HOSTILE_DYNAMIC' });
  });

  it('a single hostile-dynamic reading does not stop the agent — a brief storm gets a chance to settle', async () => {
    let extractCount = 0;
    const respond = (sent: unknown, emit: (m: unknown) => void) => {
      const msg = sent as { type: string; actionId?: string };
      if (msg.type === 'extract') {
        extractCount += 1;
        emit({ type: 'graph', frame: 'f-0', nodes: [NODE], removed: [], textRuns: [], privacyEpoch: 0, reason: 'initial', hostileDynamic: extractCount === 1 });
      }
      if (msg.type === 'dispatch-action') {
        emit({ type: 'action-result', actionId: msg.actionId, ok: true });
        emit({ type: 'settled', actionId: msg.actionId });
      }
    };
    const sendToGateway = vi
      .fn()
      .mockResolvedValueOnce({ step_id: 's-1', actions: [{ op: 'click', node: 'n-1' }] })
      .mockResolvedValueOnce({ step_id: 's-2', actions: [{ op: 'done' }] });
    const { session, events } = buildSession(sendToGateway, respond);

    await session.start('click sign in');

    expect(session.getState()).toBe('DONE');
    expect(events.some((e) => e.type === 'stopped')).toBe(false);
  });
});

// T-6.9, design.md §18.3 — `dom_only` "disables Channel V; never attaches images," exactly the
// image-path-disabled shape hostile-dynamic mode already produces (T-6.7) — see that check in
// session.ts's step loop. Proven here by a `perception.capture` that THROWS if ever called: if
// this arm were wired wrong and still attempted a capture, this test would fail loudly rather
// than silently passing on an untested path.
describe('Session — dom_only ablation arm (T-6.9)', () => {
  it('never calls capture()/the perception client even though deps.perception is present', async () => {
    const sendToGateway = vi.fn().mockResolvedValue({ step_id: 's-1', actions: [{ op: 'done', summary: 'ok' }] });
    const { session, events } = buildSession(sendToGateway, graphResponder, {
      ablation: 'dom_only',
      perception: {
        client: {} as PerceptionClient,
        capture: async () => {
          throw new Error('capture() must never be called under dom_only');
        },
      },
    });

    await session.start('report the page');

    expect(session.getState()).toBe('DONE');
    expect(events.some((e) => e.type === 'stopped')).toBe(false);
  });
});

// T-6.12 (FR-36, design.md §7.1 step 9) — session un-redact, the only de-escalation path besides
// a versioned policy allow-rule. Exercised through the real `Session.start()`/`getLedger()` path,
// not by reaching into private state — `unredactedRefs` is a private field precisely so nothing
// outside this class can touch it except through the audited `unredact()` method.
const EMAIL_NODE: WireScreenNode = {
  id: 'n-2',
  frame: 'f-0',
  role: 'textbox',
  name: 'Contact email',
  box: [0, 0, 100, 30],
  z: 0,
  state: { focused: false, disabled: false, readonly: false, required: false, hasValue: true, valueLen: 17, occluded: false, volatile: false },
  affordances: ['type'],
  field: { inputType: 'email', maskedCss: false, valueRead: true, value: 'user@example.com' },
  container: 'root',
  textRuns: [],
};

function emailGraphResponder(sent: unknown, emit: (m: unknown) => void): void {
  const msg = sent as { type: string; actionId?: string };
  if (msg.type === 'extract') {
    emit({ type: 'graph', frame: 'f-0', nodes: [EMAIL_NODE], removed: [], textRuns: [], privacyEpoch: 0, reason: 'initial', hostileDynamic: false });
  }
  if (msg.type === 'dispatch-action') {
    emit({ type: 'action-result', actionId: msg.actionId, ok: true });
    emit({ type: 'settled', actionId: msg.actionId });
  }
}

describe('Session — un-redact (T-6.12, FR-36)', () => {
  it('an unknown ref is refused: returns false and records nothing in the ledger', async () => {
    const sendToGateway = vi.fn().mockResolvedValue({ step_id: 's-1', actions: [{ op: 'done' }] });
    const { session } = buildSession(sendToGateway, emailGraphResponder);
    await session.start('report contact info');

    expect(session.unredact('⟪EMAIL#999⟫', 'not real')).toBe(false);
    expect(session.getLedger().unredactEvents()).toHaveLength(0);
  });

  it('un-redacting a real minted ref records an audited ledger event with the reason', async () => {
    const sendToGateway = vi.fn().mockResolvedValue({ step_id: 's-1', actions: [{ op: 'done' }] });
    const { session } = buildSession(sendToGateway, emailGraphResponder);
    await session.start('report contact info');

    const value = session.getLedger().latest()!.payload.nodes[0]!.value as { kind: string; ref?: string };
    expect(value.kind).toBe('placeholder');
    const ref = value.ref!;

    expect(session.unredact(ref, 'user asked to share their own email')).toBe(true);
    const events = session.getLedger().unredactEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ ref, entity: 'EMAIL', reason: 'user asked to share their own email' });
  });

  it('a subsequent step sends the same value as raw text, not a placeholder, once un-redacted', async () => {
    // Same forward-reference pattern as `buildSession`'s own `session` above (its comment there
    // explains why) — needed here too since `sendToGateway`'s mock closes over `session` before
    // `buildSession()` (which constructs it) is even called.
    // eslint-disable-next-line prefer-const
    let session!: Session;
    let stepCount = 0;
    // The un-redact call has to land BETWEEN step 1 (which mints the ref) and step 2 (which
    // should see it de-escalated) — `session.start()` runs the whole task to completion, so
    // there's no external hook mid-task except this mock itself, which the step loop already
    // calls once per step, strictly after that step's own ledger entry is recorded (guard runs
    // before the server round trip — see session.ts's step loop order).
    const sendToGateway = vi.fn().mockImplementation(async () => {
      stepCount += 1;
      if (stepCount === 1) {
        const firstValue = session.getLedger().latest()!.payload.nodes[0]!.value as { kind: string; ref?: string };
        session.unredact(firstValue.ref!, 'confirmed by user');
        return { step_id: 's-1', actions: [{ op: 'wait', ms: 1 }] };
      }
      return { step_id: 's-2', actions: [{ op: 'done' }] };
    });
    ({ session } = buildSession(sendToGateway, emailGraphResponder));
    await session.start('report contact info');

    // The FIRST step was already sent as a placeholder (un-redact can only affect FUTURE steps,
    // never rewrite a payload already sent — design.md's own fail-closed framing for irreversible
    // network sends). The SECOND step is where the de-escalation actually shows.
    const firstValue = session.getLedger().all()[0]!.payload.nodes[0]!.value as { kind: string };
    expect(firstValue.kind).toBe('placeholder');
    const secondValue = session.getLedger().all()[1]!.payload.nodes[0]!.value as { kind: string; text?: string };
    expect(secondValue.kind).toBe('text');
    expect(secondValue.text).toBe('user@example.com');
  });
});

// T-6.13 (FR-8, NG-8) — session-level CAPTCHA detection stops the agent before it ever builds a
// payload or calls the server, "no solving attempt is ever made" in the strongest possible sense.
const CAPTCHA_NODE: WireScreenNode = {
  id: 'n-3',
  frame: 'f-0',
  role: 'generic',
  name: '',
  box: [0, 0, 300, 78],
  z: 0,
  state: { focused: false, disabled: false, readonly: false, required: false, hasValue: false, valueLen: 0, occluded: false, volatile: false },
  affordances: [],
  container: 'root',
  textRuns: [],
  domSignal: { entity: 'CAPTCHA', score: 1.0, valueRead: false },
};

function captchaGraphResponder(sent: unknown, emit: (m: unknown) => void): void {
  const msg = sent as { type: string };
  if (msg.type === 'extract') {
    emit({ type: 'graph', frame: 'f-0', nodes: [CAPTCHA_NODE], removed: [], textRuns: [], privacyEpoch: 0, reason: 'initial', hostileDynamic: false });
  }
}

describe('Session — CAPTCHA detection (T-6.13, FR-8/NG-8)', () => {
  it('stops with CAPTCHA_DETECTED and never calls the server at all', async () => {
    const sendToGateway = vi.fn().mockResolvedValue({ step_id: 's-1', actions: [{ op: 'done' }] });
    const { session, events } = buildSession(sendToGateway, captchaGraphResponder);

    await session.start('sign in');

    expect(session.getState()).toBe('STOPPED');
    expect(events).toContainEqual({ type: 'stopped', reason: 'CAPTCHA_DETECTED' });
    expect(sendToGateway).not.toHaveBeenCalled();
  });

  it('a page with no CAPTCHA is completely unaffected', async () => {
    const sendToGateway = vi.fn().mockResolvedValue({ step_id: 's-1', actions: [{ op: 'done' }] });
    const { session, events } = buildSession(sendToGateway, graphResponder);

    await session.start('log in');

    expect(session.getState()).toBe('DONE');
    expect(events.some((e) => e.type === 'stopped' && e.reason === 'CAPTCHA_DETECTED')).toBe(false);
  });
});

// phase_ui_panel.md U4 — the live step card is fed by `stage` and `plan` events. These tests pin
// down what the card is allowed to rely on: real stage boundaries in order, a plan that carries
// only sanitized names and placeholder refs, and no vault value in ANY event.
describe('Session — stage and plan events (U4)', () => {
  const STAGES = ['observe', 'perceive', 'sanitize', 'guard', 'server', 'validate', 'act'];
  const stageEvents = (events: SessionEvent[]) => events.filter((e): e is Extract<SessionEvent, { type: 'stage' }> => e.type === 'stage');

  it('emits the seven stages in pipeline order for a step, stamped with the step index and budget', async () => {
    const sendToGateway = vi.fn().mockResolvedValue({ step_id: 's-1', actions: [{ op: 'done' }] });
    const { session, events } = buildSession(sendToGateway, graphResponder);
    await session.start('log in');

    const stages = stageEvents(events);
    expect(stages.map((e) => e.stage)).toEqual(STAGES);
    expect(stages.every((e) => e.stepIndex === 1)).toBe(true);
    expect(stages.every((e) => e.maxSteps === 30)).toBe(true);
  });

  it('timestamps never go backwards, so a stage duration is never negative', async () => {
    const sendToGateway = vi.fn().mockResolvedValue({ step_id: 's-1', actions: [{ op: 'done' }] });
    const { session, events } = buildSession(sendToGateway, graphResponder);
    await session.start('log in');
    const at = stageEvents(events).map((e) => e.at);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it('the server stage begins after the guard stage and before the network call returns', async () => {
    let eventsAtCall = 0;
    // eslint-disable-next-line prefer-const
    let captured!: SessionEvent[];
    const sendToGateway = vi.fn().mockImplementation(async () => {
      eventsAtCall = captured.filter((e) => e.type === 'stage').length;
      return { step_id: 's-1', actions: [{ op: 'done' }] };
    });
    const built = buildSession(sendToGateway, graphResponder);
    captured = built.events;
    await built.session.start('log in');
    // observe, perceive, sanitize, guard, server have all started by the time the gateway is called.
    expect(eventsAtCall).toBe(5);
  });

  it('each step restarts the stage sequence with its own index', async () => {
    const sendToGateway = vi
      .fn()
      .mockResolvedValueOnce({ step_id: 's-1', actions: [{ op: 'click', node: 'n-1' }] })
      .mockResolvedValueOnce({ step_id: 's-2', actions: [{ op: 'done' }] });
    const { session, events } = buildSession(sendToGateway, graphResponder);
    await session.start('click sign in');
    const stages = stageEvents(events);
    expect(stages.filter((e) => e.stepIndex === 1).map((e) => e.stage)).toEqual(STAGES);
    expect(stages.filter((e) => e.stepIndex === 2).map((e) => e.stage)).toEqual(STAGES);
  });

  it('emits the plan after validation and before the act stage, with the sanitized target name', async () => {
    const sendToGateway = vi
      .fn()
      .mockResolvedValueOnce({ step_id: 's-1', actions: [{ op: 'click', node: 'n-1' }] })
      .mockResolvedValueOnce({ step_id: 's-2', actions: [{ op: 'done' }] });
    const { session, events } = buildSession(sendToGateway, graphResponder);
    await session.start('click sign in');

    const planIndex = events.findIndex((e) => e.type === 'plan');
    const actIndex = events.findIndex((e) => e.type === 'stage' && e.stage === 'act');
    expect(planIndex).toBeGreaterThan(events.findIndex((e) => e.type === 'stage' && e.stage === 'validate'));
    expect(planIndex).toBeLessThan(actIndex);
    expect(events[planIndex]).toEqual({ type: 'plan', stepIndex: 1, actions: [{ op: 'click', targetName: 'Sign in', refs: [] }] });
  });

  it('a plan targeting a node sent in an EARLIER step still shows its sanitized name', async () => {
    // Step 2's graph is a delta that no longer contains n-1, but the plan still clicks it.
    let extracts = 0;
    const respond = (sent: unknown, emit: (m: unknown) => void) => {
      const msg = sent as { type: string; actionId?: string };
      if (msg.type === 'extract') {
        extracts += 1;
        emit({ type: 'graph', frame: 'f-0', nodes: extracts === 1 ? [NODE] : [], removed: [], textRuns: [], privacyEpoch: 0, reason: 'initial', hostileDynamic: false });
      }
      if (msg.type === 'dispatch-action') {
        emit({ type: 'action-result', actionId: msg.actionId, ok: true });
        emit({ type: 'settled', actionId: msg.actionId });
      }
    };
    const sendToGateway = vi
      .fn()
      .mockResolvedValueOnce({ step_id: 's-1', actions: [{ op: 'click', node: 'n-1' }] })
      .mockResolvedValueOnce({ step_id: 's-2', actions: [{ op: 'click', node: 'n-1' }] })
      .mockResolvedValueOnce({ step_id: 's-3', actions: [{ op: 'done' }] });
    const { session, events } = buildSession(sendToGateway, respond);
    await session.start('click sign in');
    const plans = events.filter((e): e is Extract<SessionEvent, { type: 'plan' }> => e.type === 'plan');
    expect(plans.slice(0, 2).map((p) => p.actions[0])).toEqual([
      { op: 'click', targetName: 'Sign in', refs: [] },
      { op: 'click', targetName: 'Sign in', refs: [] }, // step 2's graph delta had no nodes at all
    ]);
  });

  it('a rejected plan emits no plan event, and the step ends as validation_failed', async () => {
    const sendToGateway = vi
      .fn()
      .mockResolvedValueOnce({ step_id: 's-1', actions: [{ op: 'not-a-real-op' }] })
      .mockResolvedValueOnce({ step_id: 's-2', actions: [{ op: 'done' }] });
    const { session, events } = buildSession(sendToGateway, graphResponder);
    await session.start('log in');
    const plans = events.filter((e) => e.type === 'plan') as Extract<SessionEvent, { type: 'plan' }>[];
    expect(plans.map((p) => p.stepIndex)).toEqual([2]); // only the valid second plan
    expect(events.some((e) => e.type === 'step' && e.step.outcome === 'validation_failed')).toBe(true);
    // The rejected step never reached validate-complete/act.
    expect(stageEvents(events).filter((e) => e.stepIndex === 1).map((e) => e.stage)).toEqual(['observe', 'perceive', 'sanitize', 'guard', 'server', 'validate']);
  });

  it('PRIVACY: no real value appears in any event, and a type-with-ref plan carries the ref but not the value', async () => {
    // eslint-disable-next-line prefer-const
    let session!: Session;
    let call = 0;
    const sendToGateway = vi.fn().mockImplementation(async () => {
      call += 1;
      if (call === 1) {
        const value = session.getLedger().latest()!.payload.nodes[0]!.value as { kind: string; ref?: string };
        return { step_id: 's-1', actions: [{ op: 'type', node: 'n-2', ref: value.ref }] };
      }
      return { step_id: 's-2', actions: [{ op: 'done' }] };
    });
    const built = buildSession(sendToGateway, emailGraphResponder);
    session = built.session;
    await session.start('report contact info');

    const serialised = JSON.stringify(built.events);
    expect(serialised).not.toContain('user@example.com');
    const plan = built.events.find((e): e is Extract<SessionEvent, { type: 'plan' }> => e.type === 'plan')!;
    expect(plan.actions[0]?.op).toBe('type');
    expect(plan.actions[0]?.refs[0]).toMatch(/^⟪EMAIL#\d+⟫$/);
    expect(plan.actions[0]?.targetName).toBe('Contact email');
  });

  it('PRIVACY: a literal `type` text from the server is not carried into the plan view', async () => {
    const sendToGateway = vi
      .fn()
      .mockResolvedValueOnce({ step_id: 's-1', actions: [{ op: 'type', node: 'n-2', text: 'SECRET-LITERAL-FROM-MODEL' }] })
      .mockResolvedValueOnce({ step_id: 's-2', actions: [{ op: 'done' }] });
    const { session, events } = buildSession(sendToGateway, emailGraphResponder);
    await session.start('x');
    const plan = events.find((e): e is Extract<SessionEvent, { type: 'plan' }> => e.type === 'plan');
    expect(plan).toBeDefined();
    expect(JSON.stringify(plan)).not.toContain('SECRET-LITERAL-FROM-MODEL');
  });
});

// phase_ui_panel.md U6: every way a task can end must reach the panel as a terminal event. Three
// paths used to return from the step loop silently, so the panel stayed on "Running" for good and
// the vault was not cleared (design.md §8: cleared when the task ends).
describe('Session — every task end emits a terminal event (U6)', () => {
  function terminal(events: SessionEvent[]): SessionEvent[] {
    return events.filter((e) => e.type === 'stopped' || e.type === 'done');
  }

  it('Deny on a confirmation stops the task with CONFIRM_DECLINED and dispatches nothing', async () => {
    const sendToGateway = vi.fn().mockResolvedValue({ step_id: 's-1', actions: [{ op: 'click_point', x: 5, y: 5, label: 'Sign in' }] });
    const { session, events, port } = buildSession(sendToGateway, graphResponder, { confirm: () => Promise.resolve(false) });

    await session.start('click somewhere');

    expect(events.some((e) => e.type === 'confirmation_required')).toBe(true);
    expect(terminal(events)).toEqual([{ type: 'stopped', reason: 'CONFIRM_DECLINED' }]);
    expect(session.getState()).toBe('STOPPED');
    expect(port.sent.some((m) => (m as { type?: string }).type === 'dispatch-action')).toBe(false);
  });

  it('Stop during a confirmation ends with CANCELLED only: the cancelled prompt is not also a "decline"', async () => {
    // main.tsx settles a pending confirmation as denied when the task is stopped. That denial must
    // not produce a second terminal event (found in a real-browser run, U6).
    const sendToGateway = vi.fn().mockResolvedValue({ step_id: 's-1', actions: [{ op: 'click_point', x: 5, y: 5, label: 'Sign in' }] });
    // eslint-disable-next-line prefer-const
    let session!: Session;
    const built = buildSession(sendToGateway, graphResponder, {
      confirm: () => {
        session.cancel();
        return Promise.resolve(false);
      },
    });
    session = built.session;

    await session.start('click somewhere');

    expect(terminal(built.events)).toEqual([{ type: 'stopped', reason: 'CANCELLED' }]);
    expect(session.getState()).toBe('CANCELLED');
  });

  it('an action the page refuses stops the task with the page’s own reason code', async () => {
    const sendToGateway = vi.fn().mockResolvedValue({ step_id: 's-1', actions: [{ op: 'click', node: 'n-1' }] });
    const refuses = (sent: unknown, emit: (m: unknown) => void) => {
      const msg = sent as { type: string; actionId?: string };
      if (msg.type === 'dispatch-action') return emit({ type: 'action-result', actionId: msg.actionId, ok: false, reason: 'HIT_TEST_FAILED' });
      graphResponder(sent, emit);
    };
    const { session, events } = buildSession(sendToGateway, refuses);

    await session.start('click sign in');

    expect(terminal(events)).toEqual([{ type: 'stopped', reason: 'HIT_TEST_FAILED' }]);
    expect(session.getState()).toBe('STOPPED');
  });

  it('a refused rehydration stops the task with the vault’s reason code', async () => {
    // A ref the vault never minted: resolveFor refuses it with REF_UNKNOWN.
    const sendToGateway = vi.fn().mockResolvedValue({ step_id: 's-1', actions: [{ op: 'type', node: 'n-1', ref: '⟪EMAIL#9⟫' }] });
    const { session, events } = buildSession(sendToGateway, graphResponder);

    await session.start('fill it');

    expect(events.some((e) => e.type === 'rehydration_rejected')).toBe(true);
    expect(terminal(events)).toHaveLength(1);
    expect(terminal(events)[0]).toMatchObject({ type: 'stopped' });
    expect(session.getState()).toBe('STOPPED');
  });
});

describe('Session — guard_blocked carries the guard’s own count (U.20)', () => {
  it('the event and the ledger verdict carry the same count', async () => {
    const sendToGateway = vi.fn();
    const respond = (sent: unknown, emit: (m: unknown) => void) => {
      const msg = sent as { type: string };
      if (msg.type !== 'extract') return;
      emit({ type: 'graph', frame: 'f-0', nodes: [{ ...NODE, name: 'CANARYAAAA1111 and CANARYBBBB2222' }], removed: [], textRuns: [], privacyEpoch: 0, reason: 'initial', hostileDynamic: false });
    };
    const { session, events } = buildSession(sendToGateway, respond, { canaries: ['CANARYAAAA1111', 'CANARYBBBB2222', 'CANARYCCCC3333'] });

    await session.start('report');

    expect(sendToGateway).not.toHaveBeenCalled();
    expect(events).toContainEqual({ type: 'guard_blocked', rule: 'CANARY', entity: undefined, count: 2 });
    expect(session.getLedger().latest()?.guardVerdict).toEqual({ ok: false, rule: 'CANARY', entity: undefined, count: 2 });
  });
});

// U.21: the done card's "Export ledger" saves `getLedger().export()` verbatim. The ledger holds
// placeholders, counts and sanitized payloads; the export must carry no vault value.
describe('Ledger export (U.21)', () => {
  it('PRIVACY: the downloaded file equals getLedger().export() and contains no vault value', async () => {
    const { downloadJson } = await import('../../src/ui/download');
    // eslint-disable-next-line prefer-const
    let session!: Session;
    let call = 0;
    const sendToGateway = vi.fn().mockImplementation(async () => {
      call += 1;
      if (call === 1) {
        const value = session.getLedger().latest()!.payload.nodes[0]!.value as { ref?: string };
        return { step_id: 's-1', actions: [{ op: 'type', node: 'n-2', ref: value.ref }] };
      }
      return { step_id: 's-2', actions: [{ op: 'done' }] };
    });
    const built = buildSession(sendToGateway, emailGraphResponder);
    session = built.session;
    await session.start('report contact info');

    let saved: Blob | undefined;
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      saved = blob as Blob;
      return 'blob:test';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const entries = session.getLedger().export();
    downloadJson('aegis-ledger.json', entries);
    const text = await saved!.text();

    expect(text).toBe(JSON.stringify(entries, null, 2));
    expect(JSON.parse(text)).toEqual(JSON.parse(JSON.stringify(entries)));
    expect(text).toMatch(/⟪EMAIL#\d+⟫/); // the export is not trivially empty: it holds the placeholder…
    expect(text).not.toContain('user@example.com'); // …and never the value
    expect(text.toLowerCase()).not.toContain('user@example.com'.toLowerCase());
    vi.restoreAllMocks();
  });
});

// ---------------------------------------------------------------------------------------------
// U7: the confirmation card's data (U.22) and the on-page outline's lifecycle (U.24).
// ---------------------------------------------------------------------------------------------
describe('Session — confirmation request and outline (U7)', () => {
  const AADHAAR = (() => {
    const body = '23456789012';
    return body + verhoeffGenerate(body);
  })();
  const SPACED = `${AADHAAR.slice(0, 4)} ${AADHAAR.slice(4, 8)} ${AADHAAR.slice(8)}`;
  // The label itself carries personal data: the card must show the sanitized name, never this.
  const AADHAAR_NODE: WireScreenNode = {
    ...EMAIL_NODE,
    id: 'n-3',
    name: 'Aadhaar number for user@example.com',
    state: { ...EMAIL_NODE.state, valueLen: 14 },
    field: { inputType: 'text', maskedCss: false, valueRead: true, value: SPACED },
  };
  const VAULT_VALUES = [AADHAAR, SPACED, 'user@example.com'];

  function aadhaarResponder(sent: unknown, emit: (m: unknown) => void): void {
    const msg = sent as { type: string; actionId?: string };
    if (msg.type === 'extract') emit({ type: 'graph', frame: 'f-0', nodes: [AADHAAR_NODE], removed: [], textRuns: [], privacyEpoch: 0, reason: 'initial', hostileDynamic: false });
    if (msg.type === 'dispatch-action') {
      emit({ type: 'action-result', actionId: msg.actionId, ok: true });
      emit({ type: 'settled', actionId: msg.actionId });
    }
  }

  /** Runs a task whose first plan types the Aadhaar ref back into its field (CRITICAL → confirm). */
  async function runRehydration(decide: (session: Session) => Promise<boolean>) {
    // eslint-disable-next-line prefer-const
    let session!: Session;
    let call = 0;
    const sendToGateway = vi.fn().mockImplementation(async () => {
      call += 1;
      if (call === 1) {
        const node = session.getLedger().latest()!.payload.nodes.find((n) => n.id === 'n-3')!;
        return { step_id: 's-1', actions: [{ op: 'type', node: 'n-3', ref: (node.value as { ref: string }).ref }] };
      }
      return { step_id: 's-2', actions: [{ op: 'done' }] };
    });
    const built = buildSession(sendToGateway, aadhaarResponder, { confirm: () => decide(session) });
    session = built.session;
    await session.start('fill in the aadhaar');
    const sent = built.port.sent as Array<{ type: string; verb?: string; nodeId?: string; action?: { op: string } }>;
    return { ...built, session, sent };
  }

  const kinds = (sent: Array<{ type: string }>) => sent.map((m) => m.type).filter((t) => t.startsWith('overlay') || t === 'dispatch-action');

  it('the card gets a masked preview (last 4 only), the ref, and the SANITIZED target name', async () => {
    const { events } = await runRehydration(() => Promise.resolve(true));
    const confirm = events.find((e): e is Extract<SessionEvent, { type: 'confirmation_required' }> => e.type === 'confirmation_required')!;
    expect(confirm.risk).toBe('high');
    expect(confirm.request.op).toBe('type');
    expect(confirm.request.reasons).toEqual(['rehydrate_critical']);
    expect(confirm.request.values).toHaveLength(1);
    expect(confirm.request.values[0]).toMatchObject({ entity: 'AADHAAR', sensitivity: 'CRITICAL', masked: '••••••••' + AADHAAR.slice(-4) });
    expect(confirm.request.values[0]!.ref).toMatch(/^⟪AADHAAR#\d+⟫$/);
    expect(confirm.request.targetName).toMatch(/⟪EMAIL#\d+⟫/);
    expect(confirm.request.outlined).toBe(true);
  });

  it('PRIVACY (U.22): no vault value appears in ANY event of the task, in any form', async () => {
    const { events } = await runRehydration(() => Promise.resolve(true));
    expect(events.some((e) => e.type === 'confirmation_required')).toBe(true);
    const serialised = JSON.stringify(events);
    for (const value of VAULT_VALUES) expect(serialised, value).not.toContain(value);
    // Not even as a run of its digits with other separators.
    expect(serialised.replace(/[^0-9]/g, '')).not.toContain(AADHAAR);
  });

  it('PRIVACY: the outline message carries only a verb and a node id', async () => {
    const { sent } = await runRehydration(() => Promise.resolve(true));
    const outline = sent.find((m) => m.type === 'overlay-target');
    expect(outline).toEqual({ type: 'overlay-target', verb: 'type', nodeId: 'n-3' });
  });

  it('Allow: outline shown, then cleared BEFORE the action is dispatched', async () => {
    const { sent, session } = await runRehydration(() => Promise.resolve(true));
    expect(kinds(sent)).toEqual(['overlay-target', 'overlay-clear', 'dispatch-action']);
    expect(session.getState()).toBe('DONE');
  });

  it('Deny (and the card’s timeout, which is a deny): outline cleared, nothing dispatched', async () => {
    const { sent, events } = await runRehydration(() => Promise.resolve(false));
    expect(kinds(sent)).toEqual(['overlay-target', 'overlay-clear']);
    expect(events.filter((e) => e.type === 'stopped')).toEqual([{ type: 'stopped', reason: 'CONFIRM_DECLINED' }]);
  });

  it('Stop while the card is open: outline cleared, nothing dispatched, one CANCELLED', async () => {
    const { sent, events } = await runRehydration((session) => {
      session.cancel();
      return Promise.resolve(false);
    });
    expect(kinds(sent)).not.toContain('dispatch-action');
    expect(kinds(sent).indexOf('overlay-clear')).toBeGreaterThan(kinds(sent).indexOf('overlay-target'));
    expect(events.filter((e) => e.type === 'stopped')).toEqual([{ type: 'stopped', reason: 'CANCELLED' }]);
  });

  it('PRIVACY: a presence-only entity is masked with bullets ONLY, no last 4 (defence in depth)', async () => {
    // Presence-only values are never minted as refs on this path, so the server cannot normally ask
    // to type one back. If one ever got into the vault, the card must still not reveal its tail.
    const SECRET = 'correct-horse-battery-staple-9876';
    // eslint-disable-next-line prefer-const
    let session!: Session;
    const sendToGateway = vi.fn().mockImplementation(async () => {
      const vault = (session as unknown as { vault: { mint: (e: string, v: string, c: object) => string } }).vault;
      const ref = vault.mint('PASSWORD', SECRET, { originKey: 'http://localhost:5600', stepId: 's-1', class: 'CRITICAL' });
      return { step_id: 's-1', actions: [{ op: 'type', node: 'n-2', ref }] };
    });
    const built = buildSession(sendToGateway, emailGraphResponder, { confirm: () => Promise.resolve(false) });
    session = built.session;
    await session.start('fill the password');
    const confirm = built.events.find((e): e is Extract<SessionEvent, { type: 'confirmation_required' }> => e.type === 'confirmation_required')!;
    expect(confirm.request.values[0]).toMatchObject({ entity: 'PASSWORD', masked: '••••••••' });
    expect(JSON.stringify(built.events)).not.toContain('9876');
    expect(JSON.stringify(built.events)).not.toContain('correct-horse');
  });

  it('Stop clears the outline itself even if the pending prompt never settles', async () => {
    const sendToGateway = vi.fn().mockResolvedValue({ step_id: 's-1', actions: [{ op: 'click_point', x: 1, y: 1, label: 'x' }] });
    const built = buildSession(sendToGateway, graphResponder, { confirm: () => new Promise<boolean>(() => {}) });
    const session = built.session;
    void session.start('click it');
    await vi.waitFor(() => expect(built.events.some((e) => e.type === 'confirmation_required')).toBe(true));
    session.cancel();
    expect(built.port.sent.map((m) => (m as { type: string }).type).filter((t) => t.startsWith('overlay'))).toEqual(['overlay-target', 'overlay-clear']);
  });

  it('a click_point outlines the POINT and says why it needs confirming', async () => {
    const sendToGateway = vi
      .fn()
      .mockResolvedValueOnce({ step_id: 's-1', actions: [{ op: 'click_point', x: 40, y: 12, label: 'Sign in' }] })
      .mockResolvedValue({ step_id: 's-2', actions: [{ op: 'done' }] });
    const { session, events, port } = buildSession(sendToGateway, graphResponder, { confirm: () => Promise.resolve(true) });
    await session.start('click it');
    const confirm = events.find((e): e is Extract<SessionEvent, { type: 'confirmation_required' }> => e.type === 'confirmation_required')!;
    expect(confirm.risk).toBe('medium');
    expect(confirm.request).toEqual({ op: 'click_point', reasons: ['click_point'], values: [], outlined: true });
    expect(port.sent).toContainEqual({ type: 'overlay-target', verb: 'click', point: { x: 40, y: 12 } });
  });
});
