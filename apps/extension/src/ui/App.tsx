// phase_ui_panel.md §4.1 — the panel layout, as a presentational component. `main.tsx` owns the
// Session, worker and capture wiring and hands this component a `PanelModel` plus callbacks; this
// file owns what is where:
//
//   Header (sticky)
//   Task bar + pinned decision card (sticky, one block)
//   Flow status card
//   Tabs: Server saw | Timeline | Report
//   Footer (sticky)

import { useEffect, useRef } from 'preact/hooks';
import type { HealthState } from './useHealth';
import type { MemoryReading } from './memory';
import { Footer } from './Footer';
import { Header } from './Header';
import { StatusZone } from './StatusZone';
import { StepTimeline } from './StepTimeline';
import { TaskInput } from './TaskInput';
import { Tabs, type TabItem } from './primitives/Tabs';
import { ReportTab } from './tabs/ReportTab';
import { ServerSawTab } from './tabs/ServerSawTab';
import { isTaskLive, selectedEntry, TAB_IDS, type PanelModel, type TabId } from './store';

export interface AppProps {
  model: PanelModel;
  health: HealthState;
  backend: 'webgpu' | 'wasm' | null;
  modelsLoadedMB: number | null;
  memory: MemoryReading | null;
  showRawPayload: boolean;
  onStart: (task: string) => void;
  onStop: () => void;
  onOpenSettings: () => void;
  onSelectTab: (tab: TabId) => void;
  onConfirmDecision: (allowed: boolean) => void;
  onGuardRetry: () => void;
  onGuardStop: () => void;
  onSelectStep: (stepId: string | null) => void;
  onUnredact: (ref: string, reason: string) => void;
}

const TAB_LABELS: Record<TabId, string> = { server: 'Server saw', timeline: 'Timeline', report: 'Report' };

export function App(props: AppProps) {
  const { model } = props;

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
  const tabs: TabItem[] = TAB_IDS.map((id) => ({ id, label: TAB_LABELS[id], badge: id === 'report' && model.reportUnseen }));

  return (
    <div class="a-panel">
      <Header health={props.health} backend={props.backend} onOpenSettings={props.onOpenSettings} />

      <div class="a-sticky-top" ref={stickyRef}>
        <TaskInput running={isTaskLive(model.panelState)} onStart={props.onStart} onStop={props.onStop} />
        <StatusZone model={model} slot="pinned" onConfirmDecision={props.onConfirmDecision} onGuardRetry={props.onGuardRetry} onGuardStop={props.onGuardStop} />
      </div>

      <div class="a-panel__body">
        <StatusZone model={model} slot="flow" onConfirmDecision={props.onConfirmDecision} onGuardRetry={props.onGuardRetry} onGuardStop={props.onGuardStop} />

        <Tabs items={tabs} activeId={model.activeTab} onChange={(id) => props.onSelectTab(id as TabId)} />
        <div class="a-tabpanel" role="tabpanel" id={`tabpanel-${model.activeTab}`} aria-labelledby={`tab-${model.activeTab}`} tabIndex={0}>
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
          {model.activeTab === 'timeline' && <StepTimeline steps={model.steps} />}
          {model.activeTab === 'report' && <ReportTab report={model.report} />}
        </div>
      </div>

      <Footer backend={props.backend} modelsLoadedMB={props.modelsLoadedMB} memory={props.memory} steps={model.steps} />
    </div>
  );
}
