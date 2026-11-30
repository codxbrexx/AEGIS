// phase_ui_panel.md §4.1 — the panel layout, as a presentational component. `main.tsx` owns the
// Session, worker and capture wiring and hands this component a `PanelModel` plus callbacks; this
// file owns what is where:
//
//   Header (sticky)
//   Task bar + pinned decision card (sticky, one block)
//   Flow status card
//   Tabs: Server saw | Timeline | Report
//   Footer (sticky)

import { useEffect, useRef, useState } from 'preact/hooks';
import type { KeyCheck } from '../host/egress/model-client';
import type { ProviderId } from '../host/egress/providers';
import type { GrantExplanation } from '../shared/invocation';
import type { HealthState } from './useHealth';
import type { MemoryReading } from './memory';
import { ApiKeyCard } from './ApiKeyCard';
import { Footer } from './Footer';
import { GrantRequest } from './GrantRequest';
import { Header } from './Header';
import { Button } from './primitives/Button';
import { Card } from './primitives/Card';
import { StatusZone, type StatusActions } from './StatusZone';
import { StepTimeline } from './StepTimeline';
import { TaskInput } from './TaskInput';
import { Tabs, type TabItem } from './primitives/Tabs';
import { ReportTab } from './tabs/ReportTab';
import { ServerSawTab } from './tabs/ServerSawTab';
import { isTaskLive, selectedEntry, TAB_IDS, type PanelModel, type TabId } from './store';

export interface AppProps extends StatusActions {
  model: PanelModel;
  health: HealthState;
  providerBadge?: string | null;
  backend: 'webgpu' | 'wasm' | null;
  modelsLoadedMB: number | null;
  memory: MemoryReading | null;
  showRawPayload: boolean;
  toastMessage?: string | null;
  draftTask?: string;
  onDraftChange?: (text: string) => void;
  needsKey?: boolean;
  keyCard?: {
    provider: ProviderId;
    savedKey: string;
    visible: boolean;
    onProviderChange: (provider: ProviderId) => void;
    onSave: (key: string) => void;
    onRemove: () => void;
    onTest: (key: string) => Promise<KeyCheck>;
  };
  resumableTask?: { task: string; stepsCount: number } | null;
  onResumeTask?: () => void;
  onDismissResumable?: () => void;
  grantRequest?: { explanation: GrantExplanation; onAllowAllSites: () => void; onStop: () => void } | null;
  userWait?: string | null;
  errorDetail?: string | null;
  onStart: (task: string) => void;
  onStop: () => void;
  onOpenSettings: () => void;
  onSelectTab: (tab: TabId) => void;
  onSelectStep: (stepId: string | null) => void;
  onUnredact: (ref: string, reason: string) => void;
}

const TAB_LABELS: Record<TabId, string> = { server: 'Server saw', timeline: 'Timeline', report: 'Report' };

export function App(props: AppProps) {
  const { model } = props;
  const [draftTask, setDraftTask] = useState('');
  const [announcement, setAnnouncement] = useState('');

  // The header and the task-bar block are sticky, so content scrolled to the top edge (or a control
  // focused with Tab) would sit underneath them. `scroll-padding-top` fixes that, but the block's
  // height changes with the pinned card, so it is measured, not hard-coded (WCAG 2.2 "Focus Not
  // Obscured"). Without ResizeObserver (older engines, jsdom) the CSS fallback is used.
  const stickyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = stickyRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const header = (el.previousElementSibling as HTMLElement | null)?.offsetHeight ?? 48;
      document.documentElement.style.setProperty('--a-sticky-h', `${header + el.offsetHeight}px`);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => {
      observer.disconnect();
      document.documentElement.style.removeProperty('--a-sticky-h');
    };
  }, []);

  // UI_DESIGN §10.3: announce completed steps and task done politely without announcing every stage tick.
  const lastStep = model.steps.at(-1);
  useEffect(() => {
    if (model.panelState === 'done') {
      setAnnouncement('Task done');
    } else if (lastStep) {
      setAnnouncement(`Step ${lastStep.stepIndex} done`);
    }
  }, [model.panelState, lastStep?.stepId]);

  // UI_DESIGN §10.1: panel-level keyboard shortcuts (Alt+1/2/3 tabs, Alt+, settings, Esc stops live task).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        if (e.key === '1') {
          e.preventDefault();
          props.onSelectTab('server');
        } else if (e.key === '2') {
          e.preventDefault();
          props.onSelectTab('timeline');
        } else if (e.key === '3') {
          e.preventDefault();
          props.onSelectTab('report');
        } else if (e.key === ',') {
          e.preventDefault();
          props.onOpenSettings();
        }
      } else if (e.key === 'Escape' && isTaskLive(model.panelState) && model.panelState !== 'awaiting-confirmation') {
        e.preventDefault();
        props.onStop();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [model.panelState, props.onSelectTab, props.onOpenSettings, props.onStop]);

  // "View blocked payload": the reducer switches to Server saw on the blocked step; focus follows, so
  // keyboard and screen-reader users land on what they asked to see. Preact re-renders on a
  // microtask, so a timeout runs after the new tab panel is in the DOM.
  const tabpanelRef = useRef<HTMLDivElement>(null);
  const actions: StatusActions = {
    ...props,
    onViewBlocked: () => {
      props.onViewBlocked();
      setTimeout(() => tabpanelRef.current?.focus(), 0);
    },
    onSelectPrompt: (prompt) => {
      setDraftTask(prompt);
      props.onDraftChange?.(prompt);
    },
    onReplyWithTask: (answer) => {
      setDraftTask(answer);
      props.onDraftChange?.(answer);
      props.onStop();
    },
  };
  const tabs: TabItem[] = TAB_IDS.map((id) => ({ id, label: TAB_LABELS[id], badge: id === 'report' && model.reportUnseen }));
  const live = isTaskLive(model.panelState);

  return (
    <div class="a-panel">
      <Header health={props.health} providerBadge={props.providerBadge} backend={props.backend} onOpenSettings={props.onOpenSettings} />

      <div class="a-sticky-top" ref={stickyRef}>
        {/* Keyed by the epoch so "New task" gives an empty, focused task bar. */}
        <TaskInput
          key={model.inputEpoch}
          running={live}
          disabled={props.needsKey}
          initialValue={draftTask}
          value={props.draftTask}
          onValueChange={props.onDraftChange}
          onStart={(task) => {
            setDraftTask('');
            props.onStart(task);
          }}
          onStop={props.onStop}
        />
        {props.grantRequest && (
          <GrantRequest explanation={props.grantRequest.explanation} onAllowAllSites={props.grantRequest.onAllowAllSites} onStop={props.grantRequest.onStop} />
        )}
        {props.userWait && (
          <Card tone="warn" role="status" data-testid="user-wait">
            <p class="a-card__title">Paused</p>
            <p class="a-card__body a-text-sm">{props.userWait}</p>
          </Card>
        )}
        <StatusZone model={model} slot="pinned" actions={actions} errorDetail={props.errorDetail} />
      </div>

      <div class="a-panel__body a-scroll">
        {props.toastMessage && (
          <div class="a-toast" role="status">
            {props.toastMessage}
          </div>
        )}
        <div class="a-sr-only" aria-live="polite" aria-atomic="true">
          {announcement}
        </div>
        {props.keyCard?.visible && (
          <ApiKeyCard
            provider={props.keyCard.provider}
            onProviderChange={props.keyCard.onProviderChange}
            savedKey={props.keyCard.savedKey}
            onSave={props.keyCard.onSave}
            onRemove={props.keyCard.onRemove}
            onTest={props.keyCard.onTest}
          />
        )}
        {props.resumableTask && !live && (
          <Card tone="warn" role="status" data-testid="task-interrupted">
            <p class="a-card__title">Task interrupted</p>
            <p class="a-card__body a-text-sm">
              The AEGIS panel was closed while this task was running ({props.resumableTask.stepsCount} steps). Resume continues it from where it left off.
            </p>
            <div class="a-card__actions">
              <Button variant="primary" onClick={props.onResumeTask} disabled={props.needsKey}>
                Resume
              </Button>
              <Button variant="secondary" onClick={props.onDismissResumable}>
                Dismiss
              </Button>
            </div>
          </Card>
        )}
        <StatusZone model={model} slot="flow" actions={actions} errorDetail={props.errorDetail} />

        <Tabs items={tabs} activeId={model.activeTab} onChange={(id) => props.onSelectTab(id as TabId)} />
        <div class="a-tabpanel" ref={tabpanelRef} role="tabpanel" id={`tabpanel-${model.activeTab}`} aria-labelledby={`tab-${model.activeTab}`} tabIndex={0}>
          {model.activeTab === 'server' && (
            <ServerSawTab
              entries={model.payloads}
              entry={selectedEntry(model)}
              showRawPayload={props.showRawPayload}
              unredacted={model.unredacted}
              onSelectStep={props.onSelectStep}
              onUnredact={props.onUnredact}
            />
          )}
          {model.activeTab === 'timeline' && (
            <StepTimeline
              steps={model.steps}
              onInspectStep={(stepId) => {
                props.onSelectStep(stepId);
                props.onSelectTab('server');
              }}
            />
          )}
          {model.activeTab === 'report' && <ReportTab report={model.report} onExportLedger={model.steps.length > 0 ? props.onExportLedger : undefined} />}
        </div>
      </div>

      <Footer backend={props.backend} modelsLoadedMB={props.modelsLoadedMB} memory={props.memory} steps={model.steps} />
    </div>
  );
}
