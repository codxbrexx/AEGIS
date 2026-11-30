// @vitest-environment jsdom
// phase_ui_panel.md U.6–U.8 — Header, Footer, useHealth, readMemory. The Footer tests carry over
// what the deleted MetricsBar (T-2.28) and ResourceBar (T-4.22/T-4.23) tests asserted.
import { act } from 'preact/test-utils';
import { render } from 'preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Header } from '../../src/ui/Header';
import { Footer } from '../../src/ui/Footer';
import { HEALTH_POLL_MS, useHealth, type HealthState } from '../../src/ui/useHealth';
import { readMemory } from '../../src/ui/memory';
import type { GatewayHealth } from '../../src/host/egress/gateway-client';
import type { StepRecord } from '../../src/host/session';

let container: HTMLDivElement;
afterEach(() => {
  if (container) render(null, container);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function mount(vnode: preact.ComponentChild): HTMLDivElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  render(vnode, container);
  return container;
}

/** Hook tests must mount inside `act()`: with fake timers Preact only flushes effects there. */
function mountInAct(vnode: preact.ComponentChild): HTMLDivElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  act(() => render(vnode, container));
  return container;
}

function step(): StepRecord {
  return { stepIndex: 1, stepId: 's-1', stageTimings: { observe: 7, perceive: 0, sanitize: 1, guard: 0, server: 640, validate: 2, act: 9 }, actionsPlanned: 2, outcome: 'acted' };
}

describe('Header (U.7)', () => {
  const states: [HealthState, string][] = [
    ['ok', 'Server ok'],
    ['replay', 'Replay mode'],
    ['unreachable', 'Server unreachable'],
    ['checking', 'Checking…'],
  ];
  it.each(states)('shows the %s state as the text "%s" (never colour alone)', (health, label) => {
    const el = mount(<Header health={health} backend={null} onOpenSettings={() => {}} />);
    expect(el.querySelector('.a-header__status')?.textContent).toBe(label);
    // The label ellipsises on a narrow panel; the full text stays reachable (UX-2).
    expect(el.querySelector('.a-header__status')?.getAttribute('title')).toBe(label);
  });

  it('shows the vision backend pill, "Not loaded" before the worker reports one', () => {
    expect(mount(<Header health="ok" backend="webgpu" onOpenSettings={() => {}} />).querySelector('.a-pill')?.textContent).toBe('WebGPU');
    expect(mount(<Header health="ok" backend="wasm" onOpenSettings={() => {}} />).querySelector('.a-pill')?.textContent).toBe('WASM');
    expect(mount(<Header health="ok" backend={null} onOpenSettings={() => {}} />).querySelector('.a-pill')?.textContent).toBe('Not loaded');
  });

  it('has a labelled settings button that fires onOpenSettings', () => {
    const onOpenSettings = vi.fn();
    const el = mount(<Header health="ok" backend={null} onOpenSettings={onOpenSettings} />);
    const button = el.querySelector('button[aria-label="Settings"]') as HTMLButtonElement;
    button.click();
    expect(onOpenSettings).toHaveBeenCalledOnce();
  });

  it('announces status changes politely (role=status)', () => {
    const el = mount(<Header health="ok" backend={null} onOpenSettings={() => {}} />);
    expect(el.querySelector('[role="status"]')).not.toBeNull();
  });
});

describe('Footer (U.8)', () => {
  it('shows "—" for every unknown value', () => {
    const el = mount(<Footer backend={null} modelsLoadedMB={null} memory={null} steps={[]} />);
    expect(el.textContent).toBe('Models —·—·Mem —·Last step —');
  });

  it('shows models MB and backend (carried over from ResourceBar)', () => {
    const el = mount(<Footer backend="webgpu" modelsLoadedMB={21.4} memory={null} steps={[]} />);
    expect(el.textContent).toContain('Models 21.4 MB');
    expect(el.textContent).toContain('WebGPU');
  });

  it('reflects the latest step total once one lands (carried over from MetricsBar)', () => {
    const el = mount(<Footer backend="wasm" modelsLoadedMB={21.4} memory={null} steps={[step()]} />);
    expect(el.textContent).toContain('Last step 659 ms'); // 7+0+1+0+640+2+9
    expect(el.textContent).toContain('WASM');
  });

  it('labels a device-memory bucket as the device, never as AEGIS usage', () => {
    const el = mount(<Footer backend={null} modelsLoadedMB={null} memory={{ kind: 'device', gb: 8 }} steps={[]} />);
    expect(el.textContent).toContain('Mem ~8 GB (device)');
  });

  it('shows a measured reading as plain MB', () => {
    const el = mount(<Footer backend={null} modelsLoadedMB={null} memory={{ kind: 'measured', mb: 182.34 }} steps={[]} />);
    expect(el.textContent).toContain('Mem 182.3 MB');
  });
});

describe('useHealth (U.6)', () => {
  function Probe({ check, paused, onValue }: { check: () => Promise<GatewayHealth>; paused: boolean; onValue: (v: HealthState) => void }) {
    onValue(useHealth(check, paused));
    return null;
  }
  function setVisibility(state: 'visible' | 'hidden') {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  }
  beforeEach(() => {
    vi.useFakeTimers();
    setVisibility('visible');
  });
  afterEach(() => setVisibility('visible'));

  async function flush() {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
  }

  it('starts as "checking", checks immediately, and shows what the gateway said', async () => {
    const check = vi.fn().mockResolvedValue('replay');
    let seen: HealthState = 'ok';
    const values: HealthState[] = [];
    mountInAct(<Probe check={check} paused={false} onValue={(v) => { seen = v; values.push(v); }} />);
    expect(values[0]).toBe('checking');
    await flush();
    expect(check).toHaveBeenCalledTimes(1);
    expect(seen).toBe('replay');
  });

  it('polls every 30 s while visible', async () => {
    const check = vi.fn().mockResolvedValue('ok');
    mountInAct(<Probe check={check} paused={false} onValue={() => {}} />);
    await flush();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(HEALTH_POLL_MS * 2);
    });
    expect(check).toHaveBeenCalledTimes(3);
  });

  it('does not poll while paused (a task is running)', async () => {
    const check = vi.fn().mockResolvedValue('ok');
    mountInAct(<Probe check={check} paused={true} onValue={() => {}} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(HEALTH_POLL_MS * 3);
    });
    expect(check).not.toHaveBeenCalled();
  });

  it('checks immediately when the task ends (paused → not paused)', async () => {
    const check = vi.fn().mockResolvedValue('ok');
    mountInAct(<Probe check={check} paused={true} onValue={() => {}} />);
    await flush();
    expect(check).not.toHaveBeenCalled();
    act(() => render(<Probe check={check} paused={false} onValue={() => {}} />, container));
    await flush();
    expect(check).toHaveBeenCalledTimes(1);
  });

  it('pauses while the panel is hidden and re-checks as soon as it is visible again', async () => {
    const check = vi.fn().mockResolvedValue('ok');
    mountInAct(<Probe check={check} paused={false} onValue={() => {}} />);
    await flush();
    expect(check).toHaveBeenCalledTimes(1);

    setVisibility('hidden');
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(HEALTH_POLL_MS * 3);
    });
    expect(check).toHaveBeenCalledTimes(1); // nothing while hidden

    setVisibility('visible');
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    await flush();
    expect(check).toHaveBeenCalledTimes(2); // immediate, not after 30 s
  });

  it('a new check function (server URL or token changed) resets to "checking" and re-checks now', async () => {
    const first = vi.fn().mockResolvedValue('ok');
    const second = vi.fn().mockResolvedValue('unreachable');
    let seen: HealthState = 'checking';
    mountInAct(<Probe check={first} paused={false} onValue={(v) => (seen = v)} />);
    await flush();
    expect(seen).toBe('ok');
    act(() => render(<Probe check={second} paused={false} onValue={(v) => (seen = v)} />, container));
    await flush();
    expect(second).toHaveBeenCalledTimes(1);
    expect(seen).toBe('unreachable');
  });

  it('a slow answer from the old server cannot overwrite the new server\'s answer', async () => {
    let resolveOld!: (v: GatewayHealth) => void;
    const old = vi.fn(() => new Promise<GatewayHealth>((r) => (resolveOld = r)));
    const next = vi.fn().mockResolvedValue('replay');
    let seen: HealthState = 'checking';
    mountInAct(<Probe check={old} paused={false} onValue={(v) => (seen = v)} />);
    act(() => render(<Probe check={next} paused={false} onValue={(v) => (seen = v)} />, container));
    await flush();
    expect(seen).toBe('replay');
    await act(async () => resolveOld('ok'));
    expect(seen).toBe('replay');
  });

  it('a check that rejects is "unreachable", not an unhandled rejection', async () => {
    const check = vi.fn().mockRejectedValue(new Error('boom'));
    let seen: HealthState = 'checking';
    mountInAct(<Probe check={check} paused={false} onValue={(v) => (seen = v)} />);
    await flush();
    expect(seen).toBe('unreachable');
  });
});

describe('readMemory (U.8 — honest sources only)', () => {
  const nav = navigator as Navigator & { deviceMemory?: number };
  const perf = performance as Performance & { measureUserAgentSpecificMemory?: () => Promise<{ bytes: number }> };
  afterEach(() => {
    delete nav.deviceMemory;
    delete perf.measureUserAgentSpecificMemory;
    Object.defineProperty(globalThis, 'crossOriginIsolated', { configurable: true, value: false });
  });

  it('returns null when the browser reports nothing', async () => {
    expect(await readMemory()).toBeNull();
  });

  it('falls back to the device bucket, tagged as such', async () => {
    Object.defineProperty(nav, 'deviceMemory', { configurable: true, value: 8 });
    expect(await readMemory()).toEqual({ kind: 'device', gb: 8 });
  });

  it('uses a real measurement only when the page is cross-origin isolated', async () => {
    perf.measureUserAgentSpecificMemory = vi.fn().mockResolvedValue({ bytes: 100 * 1024 * 1024 });
    expect(await readMemory()).toBeNull(); // not isolated → measurement API must not be trusted/called
    expect(perf.measureUserAgentSpecificMemory).not.toHaveBeenCalled();
    Object.defineProperty(globalThis, 'crossOriginIsolated', { configurable: true, value: true });
    expect(await readMemory()).toEqual({ kind: 'measured', mb: 100 });
  });

  it('falls back to the device bucket when the measurement throws', async () => {
    Object.defineProperty(globalThis, 'crossOriginIsolated', { configurable: true, value: true });
    perf.measureUserAgentSpecificMemory = vi.fn().mockRejectedValue(new Error('SecurityError'));
    Object.defineProperty(nav, 'deviceMemory', { configurable: true, value: 4 });
    expect(await readMemory()).toEqual({ kind: 'device', gb: 4 });
  });
});
