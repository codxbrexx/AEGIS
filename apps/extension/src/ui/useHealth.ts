// phase_ui_panel.md §5.5 / UI_DESIGN.md §7.1 — drives the header's server status.
//
// Polling rules:
//  - check once as soon as the hook mounts, and again whenever `check` changes identity (the
//    caller recreates it when the server URL or token changes, so a Settings save re-checks
//    immediately);
//  - then every 30 s, but only while the panel is visible — a hidden side panel does nothing;
//  - becoming visible again checks immediately rather than waiting out the interval;
//  - paused while a task runs: each step's round trip already proves liveness [A].
//
// The result is what the gateway *said*. This hook never invents "ok": until the first answer
// arrives it is `checking`, and a failure is `unreachable` (UX-6, honest numbers).

import { useEffect, useState } from 'preact/hooks';
import type { GatewayHealth } from '../host/egress/gateway-client';

export type HealthState = 'checking' | GatewayHealth;

export const HEALTH_POLL_MS = 30_000;

export function useHealth(check: () => Promise<GatewayHealth>, paused: boolean): HealthState {
  const [health, setHealth] = useState<HealthState>('checking');

  useEffect(() => {
    // A different server (or token) invalidates whatever we knew about the old one.
    setHealth('checking');
  }, [check]);

  useEffect(() => {
    if (paused) return;

    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | undefined;

    const run = () => {
      check().then(
        (result) => {
          // A slow answer from a previous server/effect must not overwrite a newer one.
          if (!cancelled) setHealth(result);
        },
        () => {
          if (!cancelled) setHealth('unreachable');
        },
      );
    };
    const start = () => {
      run();
      timer ??= setInterval(run, HEALTH_POLL_MS);
    };
    const stop = () => {
      if (timer !== undefined) clearInterval(timer);
      timer = undefined;
    };
    const onVisibility = () => (document.visibilityState === 'visible' ? start() : stop());

    if (document.visibilityState === 'visible') start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [check, paused]);

  return health;
}
