// phase_ui_panel.md §4.1 — the panel layout, as a presentational component. `main.tsx` owns the
// Session, worker and capture wiring and hands this component a `PanelModel` plus callbacks; this
// file owns what is where:
//
//   Header (sticky)
//   Task bar + pinned decision card (sticky, one block)
//   Flow status card
//   Tabs: Server saw | Timeline | Report
//   Footer (sticky)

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
import { isTaskLive, TAB_IDS, type PanelModel, type TabId } from './store';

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
  onUnredact: (ref: string, reason: string) => void;
}

const TAB_LABELS: Record<TabId, string> = { server: 'Server saw', timeline: 'Timeline', report: 'Report' };

export function App(props: AppProps) {
  const { model } = props;
  const tabs: TabItem[] = TAB_IDS.map((id) => ({ id, label: TAB_LABELS[id], badge: id === 'report' && model.reportUnseen }));

  return (
    <div class="a-panel">
      <Header health={props.health} backend={props.backend} onOpenSettings={props.onOpenSettings} />

      <div class="a-sticky-top">
        <TaskInput running={isTaskLive(model.panelState)} onStart={props.onStart} onStop={props.onStop} />
        <StatusZone model={model} slot="pinned" onConfirmDecision={props.onConfirmDecision} onGuardRetry={props.onGuardRetry} onGuardStop={props.onGuardStop} />
      </div>

      <div class="a-panel__body">
        <StatusZone model={model} slot="flow" onConfirmDecision={props.onConfirmDecision} onGuardRetry={props.onGuardRetry} onGuardStop={props.onGuardStop} />

        <Tabs items={tabs} activeId={model.activeTab} onChange={(id) => props.onSelectTab(id as TabId)} />
        <div class="a-tabpanel" role="tabpanel" id={`tabpanel-${model.activeTab}`} aria-labelledby={`tab-${model.activeTab}`} tabIndex={0}>
          {model.activeTab === 'server' && <ServerSawTab payload={model.lastPayload} showRawPayload={props.showRawPayload} onUnredact={props.onUnredact} />}
          {model.activeTab === 'timeline' && <StepTimeline steps={model.steps} />}
          {model.activeTab === 'report' && <ReportTab report={model.report} />}
        </div>
      </div>

      <Footer backend={props.backend} modelsLoadedMB={props.modelsLoadedMB} memory={props.memory} steps={model.steps} />
    </div>
  );
}
