// design.md §4.1 (T-2.31/T-2.32 client side) — session open/close carry **no page data**
// (architecture §8.1), so they bypass the guard entirely; only the per-step payload goes through
// `EgressClient.sendStep`, which refuses anything not `GuardedPayload`-branded.
//
// `client`'s detector/backend/capability fields describe machinery Phase 4 builds (the perception
// worker, WebGPU/WASM backend selection) — Phase 2 has none of it running yet, so these are
// honest placeholders, not a real capability probe.

import type { SessionCreate, SessionCreated } from '@aegis/protocol';
import { createEgressClient } from './client';
import type { GuardedPayload } from './brand';

/** What the panel header shows (UI_DESIGN §7.1). `unreachable` covers every way the server can't
 * take a step right now: network error, timeout, or a 503 "not ready" (the model server is down or
 * no replay store is loaded — a step would fail, so the header must not say "ok"). */
export type GatewayHealth = 'ok' | 'replay' | 'unreachable';

/** phase_ui_panel.md §5.5 — 2 s, so a dead server shows as such quickly instead of leaving the
 * header on "Checking…". */
export const HEALTH_TIMEOUT_MS = 2000;

export interface GatewayClient {
  /** `GET /readyz`. Never throws: every failure is `'unreachable'`. Carries no page data. */
  health(): Promise<GatewayHealth>;
  openSession(): Promise<SessionCreated>;
  sendStep(sessionId: string, payload: GuardedPayload, signal: AbortSignal): Promise<unknown>;
  closeSession(sessionId: string): Promise<void>;
}

function defaultSessionCreate(browserName: 'chrome' | 'firefox'): SessionCreate {
  return {
    schema: 'AEGIS/1',
    client: {
      browser: browserName,
      extension_version: '0.1.0',
      backend: 'wasm',
      detectors: {},
      policy: 'phase2-none',
      capabilities: { l1_image: false, l2_crop: false, click_point: true },
    },
  };
}

/** design.md §4.1 (T-2.31) — "bearer token on every /v1 call." OQ-15 (docs/DECISIONS.md, still
 * open) leaves the finale's real provisioning model unresolved; `token` defaults to the same
 * `dev-token` the gateway's own `config.py` defaults `AEGIS_TOKEN` to, for local/demo use, and is
 * overridable at build time exactly like `GATEWAY_URL` above. */
export function createGatewayClient(baseUrl: string, browserName: 'chrome' | 'firefox', fetchImpl: typeof fetch = fetch, token = 'dev-token'): GatewayClient {
  const egress = createEgressClient(fetchImpl);

  return {
    async health() {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
      try {
        const response = await fetchImpl(`${baseUrl}/readyz`, { headers: { authorization: `Bearer ${token}` }, signal: controller.signal });
        if (!response.ok) return 'unreachable';
        const body = (await response.json().catch(() => null)) as { mode?: unknown } | null;
        // `record` serves a real model (it only also writes recordings), so it is a live run.
        return body?.mode === 'replay' ? 'replay' : 'ok';
      } catch {
        return 'unreachable';
      } finally {
        clearTimeout(timer);
      }
    },

    async openSession() {
      const response = await fetchImpl(`${baseUrl}/v1/sessions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify(defaultSessionCreate(browserName)),
      });
      if (!response.ok) throw new Error(`SESSION_OPEN_FAILED: ${response.status}`);
      return (await response.json()) as SessionCreated;
    },

    async sendStep(sessionId, payload, signal) {
      const response = await egress.sendStep(payload, `${baseUrl}/v1/sessions/${sessionId}/steps`, signal, token);
      if (!response.ok) throw new Error(`STEP_FAILED: ${response.status}`);
      return response.json();
    },

    async closeSession(sessionId) {
      await fetchImpl(`${baseUrl}/v1/sessions/${sessionId}`, { method: 'DELETE', headers: { authorization: `Bearer ${token}` } }).catch(() => {});
    },
  };
}
