// @vitest-environment jsdom
// Tests for U8/U9/U10 extended UI: LoadingCard, AskUserCard, Settings redesign, Theme/Projector,
// Footer latency drawer, StepTimeline newest-first + inspect, Report copy/export, DebugOverlay,
// and App keyboard shortcuts / live announcements.
import { act } from 'preact/test-utils';
import { render } from 'preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultSettings } from '../../src/host/settings/store';
import { DebugOverlay, DEBUG_OVERLAY_HOST_TAG } from '../../src/content/overlay/debug-overlay';
import { isHostToContentMessage } from '../../src/shared/messages';
import { App, type AppProps } from '../../src/ui/App';
import { AskUserCard } from '../../src/ui/AskUserCard';
import { Footer } from '../../src/ui/Footer';
import { LoadingCard } from '../../src/ui/LoadingCard';
import { Settings } from '../../src/ui/Settings';
import { StepTimeline } from '../../src/ui/StepTimeline';
import { applyDisplaySettings } from '../../src/ui/theme';
import { initialModel, panelReducer, type PanelModel } from '../../src/ui/store';
import { noopStatusActions } from './status-actions';

const mounted: HTMLDivElement[] = [];
afterEach(() => {
  for (const el of mounted.splice(0)) {
    render(null, el);
    el.remove();
  }
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.removeAttribute('data-projector');
  vi.restoreAllMocks();
});

function mount(vnode: preact.ComponentChild): HTMLDivElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  mounted.push(el);
  act(() => render(vnode, el));
  return el;
}

function appProps(model: PanelModel, overrides: Partial<AppProps> = {}): AppProps {
  return {
    model,
    health: 'ok',
    backend: null,
    modelsLoadedMB: null,
    memory: null,
    showRawPayload: true,
    onStart: () => {},
    onStop: () => {},
    onSelectTab: () => {},
    onSelectStep: () => {},
    onUnredact: () => {},
    ...noopStatusActions(),
    ...overrides,
  };
}

describe('LoadingCard (U8)', () => {
  it('renders manifest models, sizes, lazy marker, and updates progress', () => {
    const seeded = panelReducer(initialModel(), {
      type: 'task_started',
      models: [
        { id: 'face', label: 'Face detector', bytes: 232589, resident: true, state: 'verifying' },
        { id: 'vit', label: 'Vision encoder', bytes: 88687890, resident: true, state: 'loaded' },
        { id: 'ocr', label: 'OCR detector', bytes: 4819576, resident: false, state: 'lazy' },
      ],
    });
    const el = mount(<LoadingCard models={seeded.models} />);
    expect(el.textContent).toContain('Loading on-device models');
    expect(el.textContent).toContain('1 / 2');
    expect(el.textContent).toContain('Face detector');
    expect(el.textContent).toContain('Verifying…');
    expect(el.textContent).toContain('OCR detector');
    expect(el.textContent).toContain('(lazy)');
    expect(el.textContent).toContain('SHA-256 checksums verified before use.');

    const updated = panelReducer(seeded, { type: 'model_progress', id: 'face', state: 'loaded' });
    const el2 = mount(<LoadingCard models={updated.models} />);
    expect(el2.textContent).toContain('2 / 2');
  });
});

describe('Theme and Projector mode (U9)', () => {
  it('applies data-theme and data-projector onto the root element', () => {
    const root = document.createElement('html');
    applyDisplaySettings('dark', true, root);
    expect(root.getAttribute('data-theme')).toBe('dark');
    expect(root.hasAttribute('data-projector')).toBe(true);

    applyDisplaySettings('system', false, root);
    expect(root.hasAttribute('data-theme')).toBe(false);
    expect(root.hasAttribute('data-projector')).toBe(false);
  });
});

describe('Settings redesign (U9)', () => {
  it('renders grouped sections, token show/hide, entity search, test connection, and discard guard', async () => {
    const onSave = vi.fn();
    const onClose = vi.fn();
    const onTestConnection = vi.fn().mockResolvedValue('replay');

    const el = mount(
      <Settings
        value={defaultSettings('http://localhost:8787', 'secret-tok')}
        entityTypes={['AADHAAR', 'EMAIL', 'CITY']}
        taskRunning={true}
        onTestConnection={onTestConnection}
        onSave={onSave}
        onClose={onClose}
      />,
    );

    expect(el.textContent).toContain('Connection');
    expect(el.textContent).toContain('On-device models');
    expect(el.textContent).toContain('Privacy');
    expect(el.textContent).toContain('Display');
    expect(el.textContent).toContain('apply from the next task');

    const tokenInput = el.querySelector('#settings-access-token') as HTMLInputElement;
    expect(tokenInput.type).toBe('password');
    const toggleBtn = el.querySelector('button[aria-label="Show token"]') as HTMLButtonElement;
    act(() => toggleBtn.click());
    expect(tokenInput.type).toBe('text');

    const testBtn = [...el.querySelectorAll('button')].find((b) => b.textContent === 'Test')!;
    await act(async () => {
      testBtn.click();
    });
    expect(onTestConnection).toHaveBeenCalledWith('http://localhost:8787', 'secret-tok');
    expect(el.textContent).toContain('Replay mode');

    // Filter entities
    const filterInput = el.querySelector('input[aria-label="Filter entity types"]') as HTMLInputElement;
    act(() => {
      filterInput.value = 'aad';
      filterInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(el.textContent).toContain('AADHAAR');
    expect(el.textContent).not.toContain('EMAIL');

    // Change Theme to Dark -> triggers dirty state -> Close asks Discard?
    expect(el.querySelector('.a-settings__status-pill')?.textContent).toContain('Saved');
    const darkBtn = [...el.querySelectorAll('button')].find((b) => b.textContent === 'Dark')!;
    act(() => darkBtn.click());
    expect(el.querySelector('.a-settings__status-pill')?.textContent).toContain('Unsaved changes');
    const closeBtn = [...el.querySelectorAll('button')].find((b) => b.textContent === 'Close')!;
    act(() => closeBtn.click());
    expect(onClose).not.toHaveBeenCalled();
    expect(el.textContent).toContain('Discard unsaved changes?');

    const saveBtn = [...el.querySelectorAll('button')].find((b) => b.textContent === 'Save')!;
    act(() => saveBtn.click());
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ theme: 'dark' }));
  });
});

describe('AskUserCard & StepTimeline & Footer drawer (U10)', () => {
  it('AskUserCard renders question as text and submits answer', () => {
    const onReplyWithTask = vi.fn();
    const el = mount(<AskUserCard question="<b>Home</b> or office?" onReplyWithTask={onReplyWithTask} />);
    expect(el.querySelector('b')).toBeNull();
    expect(el.textContent).toContain('<b>Home</b> or office?');
    const input = el.querySelector('input[aria-label="Answer"]') as HTMLInputElement;
    act(() => {
      input.value = 'Use home address';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const btn = [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('Answer'))!;
    act(() => btn.click());
    expect(onReplyWithTask).toHaveBeenCalledWith('Use home address');
  });

  it('StepTimeline orders newest first and lets user jump to Server saw for a step', () => {
    const onInspectStep = vi.fn();
    const steps = [
      { stepIndex: 1, stepId: 's-1', stageTimings: { observe: 5, perceive: 0, sanitize: 2, guard: 1, server: 100, validate: 2, act: 5 }, actionsPlanned: 1, outcome: 'acted' as const },
      { stepIndex: 2, stepId: 's-2', stageTimings: { observe: 4, perceive: 0, sanitize: 2, guard: 1, server: 200, validate: 2, act: 4 }, actionsPlanned: 1, outcome: 'done' as const },
    ];
    const el = mount(<StepTimeline steps={steps} onInspectStep={onInspectStep} />);
    const titles = [...el.querySelectorAll('.a-timeline__title')].map((t) => t.textContent);
    expect(titles[0]).toContain('Step 2');
    expect(titles[1]).toContain('Step 1');
    const inspectBtn = el.querySelector('.a-timeline__inspect') as HTMLButtonElement;
    act(() => inspectBtn.click());
    expect(onInspectStep).toHaveBeenCalledWith('s-2');
  });

  it('Footer expands on click to show p50/p95 step latency when steps exist', () => {
    const steps = [
      { stepIndex: 1, stepId: 's-1', stageTimings: { observe: 10, perceive: 0, sanitize: 0, guard: 0, server: 90, validate: 0, act: 0 }, actionsPlanned: 1, outcome: 'acted' as const },
      { stepIndex: 2, stepId: 's-2', stageTimings: { observe: 10, perceive: 0, sanitize: 0, guard: 0, server: 290, validate: 0, act: 0 }, actionsPlanned: 1, outcome: 'done' as const },
    ];
    const el = mount(<Footer backend="webgpu" modelsLoadedMB={21.4} memory={null} steps={steps} />);
    expect(el.querySelector('.a-footer-drawer')).toBeNull();
    const footer = el.querySelector('footer.a-footer') as HTMLElement;
    act(() => footer.click());
    const drawer = el.querySelector('.a-footer-drawer');
    expect(drawer).not.toBeNull();
    expect(drawer?.textContent).toContain('p50 step');
    expect(drawer?.textContent).toContain('p95 step');
  });
});

describe('Keyboard shortcuts & DebugOverlay (U10)', () => {
  it('Alt+1/2/3 switches tabs, Alt+, opens Settings, Esc stops live task', () => {
    const onSelectTab = vi.fn();
    const onOpenSettings = vi.fn();
    const onStop = vi.fn();
    const running = panelReducer(initialModel(), { type: 'state_set', state: 'running' });
    mount(<App {...appProps(running, { onSelectTab, onOpenSettings, onStop })} />);

    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: '2', altKey: true, bubbles: true }));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: ',', altKey: true, bubbles: true }));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(onSelectTab).toHaveBeenCalledWith('timeline');
    expect(onOpenSettings).toHaveBeenCalledOnce();
    expect(onStop).toHaveBeenCalledOnce();
  });

  it('overlay-debug message passes validator and DebugOverlay mounts outside <body> in a closed root', () => {
    const msg = {
      type: 'overlay-debug',
      boxes: [
        { box: [10, 20, 100, 30], label: 'AADHAAR · CRITICAL', kind: 'redacted' },
        { box: [50, 80, 60, 40], label: 'unanalysed', kind: 'unanalysed' },
      ],
    };
    expect(isHostToContentMessage(msg)).toBe(true);

    const overlay = new DebugOverlay(document);
    overlay.show(msg.boxes as never);
    const host = document.documentElement.querySelector(DEBUG_OVERLAY_HOST_TAG);
    expect(host).not.toBeNull();
    expect(host?.parentElement).toBe(document.documentElement);
    expect(document.body.querySelector(DEBUG_OVERLAY_HOST_TAG)).toBeNull();
    expect(host?.shadowRoot).toBeNull(); // closed shadow root
    overlay.clear();
    expect(document.documentElement.querySelector(DEBUG_OVERLAY_HOST_TAG)).toBeNull();
  });
});

