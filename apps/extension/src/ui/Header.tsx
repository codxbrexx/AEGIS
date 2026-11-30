// UI_DESIGN.md §7.1 — brand, server status, vision backend, settings. 48 px, sticky.
//
// Server status is what the gateway's `/readyz` said (see `useHealth.ts`); the label for the
// "replay" state is deliberately blunt so a recorded run is never mistaken for a live one
// (NFR-15, and the demo script's "say replay mode out loud" rule).

import type { HealthState } from './useHealth';
import { GearIcon, ShieldIcon } from './icons';
import { IconButton } from './primitives/IconButton';
import { Pill } from './primitives/Pill';
import { StatusDot, type StatusTone } from './primitives/StatusDot';
import { Tooltip } from './primitives/Tooltip';

export interface HeaderProps {
  health: HealthState;
  backend: 'webgpu' | 'wasm' | null;
  providerBadge?: string | null;
  onOpenSettings: () => void;
}

const HEALTH_VIEW: Record<HealthState, { tone: StatusTone; label: string }> = {
  ok: { tone: 'ok', label: 'Server ok' },
  replay: { tone: 'warn', label: 'Replay mode' },
  unreachable: { tone: 'danger', label: 'Server unreachable' },
  checking: { tone: 'muted', label: 'Checking…' },
};

const BACKEND_LABEL = { webgpu: 'WebGPU', wasm: 'WASM' } as const;

export function Header({ health, backend, providerBadge, onOpenSettings }: HeaderProps) {
  const view = providerBadge ? { tone: 'ok' as const, label: providerBadge } : (HEALTH_VIEW[health] ?? HEALTH_VIEW.checking);
  return (
    <header class="a-header">
      <span class="a-header__brand">
        <span class="a-header__logo" aria-hidden="true">
          <ShieldIcon size={14} />
        </span>
        AEGIS
      </span>
      <span class={`a-header__status a-header__status--${view.tone}`} role="status" title={view.label}>
        <StatusDot tone={view.tone}>{view.label}</StatusDot>
      </span>
      <Tooltip text="Vision models run on your GPU (WebGPU) or CPU (WASM). Both stay on this device.">
        <Pill tone={backend === null ? 'muted' : 'ok'}>{backend === null ? 'Not loaded' : BACKEND_LABEL[backend]}</Pill>
      </Tooltip>
      <IconButton icon={<GearIcon size={17} />} label="Settings" onClick={onOpenSettings} />
    </header>
  );
}
