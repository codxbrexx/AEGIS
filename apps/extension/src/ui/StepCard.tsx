// UI_DESIGN §7.4 — the live view of the CURRENT step (the Timeline tab is the history).
//
//   Step 3 of ≤30                      ◷ 842 ms
//   ✓ observe 6 ms   ✓ perceive 14 ms   ✓ sanitize 3 ms
//   ✓ guard 2 ms     ◌ server 1.2 s     ○ validate
//   ○ act
//   → type [🔒 AADHAAR #2] into "Aadhaar number"
//   ✓ Actions run
//
// Everything shown is already known to the server: stage names and timings, and plan lines built
// from sanitized node names and placeholder refs (`actions/plan-view.ts`). Nothing here can read the
// vault or the live DOM.
//
// Deliberately not a live region: stage ticks are not announced (UI_DESIGN §10.3, "do not announce
// every stage tick"). A single polite "step done" announcement is U10's accessibility pass.

import { useEffect, useState } from 'preact/hooks';
import type { PlannedActionView } from '../host/actions/plan-view';
import type { StageName } from '../host/session';
import { ClockIcon } from './icons';
import { formatDuration } from './format';
import { Card } from './primitives/Card';
import { SealedText } from './primitives/SealedText';
import { STAGE_ORDER } from './stages';
import type { LiveStep } from './store';

export interface StepCardProps {
  live: LiveStep;
  /** The agent is paused on a decision (confirmation card open): the act stage reads "waiting for
   * you" and nothing ticks, so time spent deciding is not shown as the agent being slow. */
  waiting: boolean;
  /** Injectable clock; defaults to `Date.now`, the same clock the session stamps stage events with. */
  now?: () => number;
}

const TICK_MS = 100;

type StageView = { kind: 'done'; ms: number } | { kind: 'current'; ms: number } | { kind: 'waiting' } | { kind: 'pending' };

function stageView(live: LiveStep, stage: StageName, waiting: boolean, nowMs: number): StageView {
  const entry = live.stages[stage];
  if (entry?.durationMs !== undefined) return { kind: 'done', ms: entry.durationMs };
  if (live.stage === stage && entry) return waiting ? { kind: 'waiting' } : { kind: 'current', ms: Math.max(0, nowMs - entry.startedAt) };
  return { kind: 'pending' };
}

// [verb, joiner before the target name]. `type` reads "type X into "name""; the rest read
// `click "name"`. Unknown ops fall back to the op itself rather than being hidden.
const VERBS: Record<string, [string, string]> = {
  click: ['click', ''],
  type: ['type', 'into'],
  select: ['select in', ''],
  scroll: ['scroll', ''],
  wait: ['wait', ''],
  click_point: ['click a point on the page', ''],
  request_observation: ['look again', ''],
  report: ['report to you', ''],
  ask_user: ['ask you a question', ''],
  done: ['finish', ''],
  stop: ['stop', ''],
};

const OUTCOMES: Record<NonNullable<LiveStep['outcome']>, { glyph: string; text: string }> = {
  acted: { glyph: '✓', text: 'Actions run' },
  done: { glyph: '✓', text: 'Task finished' },
  stopped: { glyph: '■', text: 'Stopped' },
  blocked: { glyph: '✗', text: 'Blocked before sending' },
  validation_failed: { glyph: '✗', text: 'Plan rejected, looking again' },
};

const GLYPH = { done: '✓', current: '◌', waiting: '⏸', pending: '○' } as const;
const STATE_WORD = { done: 'done', current: 'running', waiting: 'waiting for you', pending: 'not yet' } as const;

function ActionLine({ action }: { action: PlannedActionView }) {
  const [verb, joiner] = VERBS[action.op] ?? [action.op, ''];
  return (
    <li class="a-step__action">
      <span aria-hidden="true">→</span> {verb}{' '}
      {action.refs.map((ref) => (
        <SealedText key={ref} text={ref} />
      ))}
      {action.refs.length > 0 && action.targetName ? ` ${joiner} ` : ''}
      {action.targetName && (
        <>
          {action.refs.length === 0 && joiner ? `${joiner} ` : ''}"<SealedText text={action.targetName} />"
        </>
      )}
    </li>
  );
}

export function StepCard({ live, waiting, now = Date.now }: StepCardProps) {
  const ticking = live.stage !== null && !waiting;
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!ticking) return;
    const id = setInterval(() => setTick((n) => n + 1), TICK_MS);
    return () => clearInterval(id);
  }, [ticking]);

  const nowMs = now();
  const started = live.stages.observe?.startedAt;
  const elapsed = live.totalMs ?? (ticking && started !== undefined ? Math.max(0, nowMs - started) : null);
  const outcome = live.outcome ? OUTCOMES[live.outcome] : null;

  return (
    <Card class="a-step">
      <div class="a-step__head">
        <span class="a-card__title">
          Step {live.stepIndex} of ≤{live.maxSteps}
        </span>
        {elapsed !== null && (
          <span class="a-step__elapsed">
            <ClockIcon size={12} /> {formatDuration(elapsed)}
          </span>
        )}
      </div>

      <ul class="a-stages">
        {STAGE_ORDER.map((stage) => {
          const view = stageView(live, stage, waiting, nowMs);
          return (
            <li key={stage} class={`a-stage a-stage--${view.kind}`}>
              <span class="a-stage__glyph" aria-hidden="true">
                {GLYPH[view.kind]}
              </span>
              <span class="a-sr-only">{STATE_WORD[view.kind]}: </span>
              {stage}
              {view.kind === 'waiting' && <span class="a-stage__time"> waiting for you</span>}
              {(view.kind === 'done' || view.kind === 'current') && <span class="a-stage__time"> {formatDuration(view.ms)}</span>}
            </li>
          );
        })}
      </ul>

      {live.actions.length > 0 && (
        <ul class="a-step__actions" aria-label="Planned actions">
          {live.actions.map((action, i) => (
            <ActionLine key={i} action={action} />
          ))}
        </ul>
      )}

      {outcome && (
        <p class="a-step__outcome">
          <span aria-hidden="true">{outcome.glyph}</span> {outcome.text}
          {live.rehydrationRejected && (
            <>
              {' '}
              (<code>{live.rehydrationRejected}</code>)
            </>
          )}
        </p>
      )}
    </Card>
  );
}
