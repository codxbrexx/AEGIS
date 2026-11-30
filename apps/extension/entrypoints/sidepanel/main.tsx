import './style.css';
import { render } from 'preact';
import { useCallback, useEffect, useReducer, useRef, useState } from 'preact/hooks';
import { ContentPortClient, connectToTab } from '../../src/host/port';
import { ensureHostPermission, requestHostPermission } from '../../src/host/platform/capabilities';
import { createGatewayClient } from '../../src/host/egress/gateway-client';
import { Session, type SessionEvent } from '../../src/host/session';
import { PerceptionClient } from '../../src/host/perception-client/client';
import { App as PanelApp } from '../../src/ui/App';
import { distinctRefs, initialModel, isTaskLive, panelReducer } from '../../src/ui/store';
import { downloadJson, ledgerFilename } from '../../src/ui/download';
import { loadStoredTab, storeTab } from '../../src/ui/tab-storage';
import { useHealth } from '../../src/ui/useHealth';
import { readMemory, type MemoryReading } from '../../src/ui/memory';
import { Settings } from '../../src/ui/Settings';
import { applyDisplaySettings } from '../../src/ui/theme';
import type { ModelLoadItem } from '../../src/ui/store';
import type { DebugOverlayBox } from '../../src/shared/messages';
import type { EntityType } from '@aegis/recognizers';
import type { AblationArm } from '../../src/shared/ablation';
import { defaultPolicy } from '@aegis/policy';
import { applyAlwaysRedact, defaultSettings, loadSettings, saveSettings, type Settings as SettingsValue } from '../../src/host/settings/store';

// phase_2_spine.md §6.7's demo default; overridable at build time. design.md §13.5's "Server URL"
// setting (T-6.11) reads/writes these through `Settings`/`settings/store.ts` now — this constant
// stays as the *build-time* default `defaultSettings()` falls back to on a fresh install, per
// that row's own "Default: build-time value".
const GATEWAY_URL = (import.meta.env.VITE_GATEWAY_URL as string | undefined) ?? 'http://localhost:8787';
// design.md §4.1 (T-2.31); OQ-15 (docs/DECISIONS.md) leaves the finale's real provisioning model
// open — `dev-token` matches the gateway's own `config.py` default for local/demo use.
const GATEWAY_TOKEN = (import.meta.env.VITE_GATEWAY_TOKEN as string | undefined) ?? 'dev-token';

// design.md §13.5, T-6.11: `Settings`'s "Per-type redaction policy" row needs every entity type
// that exists — `defaultPolicy.entityClass`'s own keys are that list already (packages/policy's
// real data), not a second hardcoded enum living here.
const SETTINGS_ENTITY_TYPES = Object.keys(defaultPolicy.entityClass) as EntityType[];

// Mirrors public/models/models.manifest.json's face entry (T-4.3). [A] Duplicated rather than
// imported: `public/` assets are runtime-fetched static files in WXT/Vite's model, not part of
// the module graph — importing JSON from there would require a build-time file read this
// entrypoint has no reason to also own. Kept in sync by hand; a mismatch fails loudly (sha256
// verification in `runtime/sessions.ts` rejects a stale hash) rather than silently.
const FACE_MODEL_SPEC = {
  id: 'face-yunet-2023mar',
  role: 'face' as const,
  url: '/models/face_detection_yunet_2023mar.onnx',
  sha256: '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4',
  resident: true,
};

// Mirrors models.manifest.json's three OCR entries (T-6.3/T-6.4) — same hand-duplication pattern
// and the same reason (public/ assets aren't part of the module graph). `resident: false`: OCR
// lazy-loads on first use (the halo re-scan today; a future T-6.5/T-6.6 fusion integration would
// be its other caller), per design.md §6.4's degradation ladder.
const OCR_DET_MODEL_SPEC = {
  id: 'ocr-det-ppocrv5-mobile',
  role: 'ocr-det' as const,
  url: '/models/ocr_det_ppocrv5_mobile.onnx',
  sha256: '4d97c44a20d30a81aad087d6a396b08f786c4635742afc391f6621f5c6ae78ae',
  resident: false,
};
const OCR_REC_EN_MODEL_SPEC = {
  id: 'ocr-rec-ppocrv5-mobile-en',
  role: 'ocr-rec' as const,
  script: 'latin' as const,
  url: '/models/ocr_rec_ppocrv5_mobile_en.onnx',
  sha256: 'c3461add59bb4323ecba96a492ab75e06dda42467c9e3d0c18db5d1d21924be8',
  dictUrl: '/models/ocr_rec_ppocrv5_mobile_en.dict.txt',
  dictSha256: 'e025a66d31f327ba0c232e03f407ae8d105e1e709e7ccb3f408aa778c24e70d6',
  resident: false,
};
const OCR_REC_DEVANAGARI_MODEL_SPEC = {
  id: 'ocr-rec-ppocrv5-mobile-devanagari',
  role: 'ocr-rec' as const,
  script: 'devanagari' as const,
  url: '/models/ocr_rec_ppocrv5_mobile_devanagari.onnx',
  sha256: 'd6f0a906580e3fa6b324a318718f1f31f268b6ea8ef985f91c2012a37f52c91e',
  dictUrl: '/models/ocr_rec_ppocrv5_mobile_devanagari.dict.txt',
  dictSha256: '09c7440bfc5477e5c41052304b6b185aff8c4a5e8b2b4c23c1c706f6fe1ee9fc',
  resident: false,
};

// Mirrors models.manifest.json's `vit-vision-clip-b32`/`vit-prompts-b32` entries (T-4.5/T-4.6),
// same hand-duplication pattern. `resident: true`: design.md §19 keeps the ViT encoder resident
// alongside the face detector, unlike OCR.
const VIT_VISION_MODEL_SPEC = {
  id: 'vit-vision-clip-b32',
  role: 'vit' as const,
  url: '/models/vit-vision.onnx',
  sha256: '2d070b5e6edc1ab9c849333753154025e780491b870bf4d0360f40b8378f19d6',
  assetUrl: '/models/vit-prompts.bin',
  assetSha256: 'e1a8968eba0269c36d56f89fefdaa340604a6b77198f77ca1f8d1f13d25417b6',
  resident: true,
};

const MANIFEST_MODEL_ITEMS: readonly ModelLoadItem[] = [
  { id: FACE_MODEL_SPEC.id, label: 'Face detector', bytes: 232589, resident: true, state: 'queued' },
  { id: VIT_VISION_MODEL_SPEC.id, label: 'Vision encoder', bytes: 88687890, resident: true, state: 'queued' },
  { id: OCR_DET_MODEL_SPEC.id, label: 'OCR detector', bytes: 4819576, resident: false, state: 'lazy' },
  { id: OCR_REC_EN_MODEL_SPEC.id, label: 'OCR recogniser (EN)', bytes: 7872351, resident: false, state: 'lazy' },
  { id: OCR_REC_DEVANAGARI_MODEL_SPEC.id, label: 'OCR recogniser (Devanagari)', bytes: 7940361, resident: false, state: 'lazy' },
];

function initialModelLoadList(): ModelLoadItem[] {
  return MANIFEST_MODEL_ITEMS.map((m) => ({ ...m }));
}

/** design.md §11.1 — the host's only reference to `perception/worker.ts`, via the `new
 * Worker(url, {type:'module'})` constructor rather than an import (the ESLint boundary rule
 * blocks `src/host/**` from importing `src/perception/**` by module path; a Worker URL is not a
 * module import — it is exactly the "talk only by message" the boundary requires). */
function createPerceptionClient(): PerceptionClient {
  const worker = new Worker(new URL('../../src/perception/worker.ts', import.meta.url), { type: 'module' });
  return new PerceptionClient(worker);
}

/** `captureVisibleTab` returns a `data:` URL, not bytes — decoded here by hand (base64 → `Blob`)
 * rather than by fetching the URL, which would (correctly) trip `check-no-network.ts`'s scan: the
 * scanner can't distinguish a `data:` URL from a real one by text alone, and a second named
 * exception isn't warranted when a manual decode is this small. */
function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(',');
  const mime = /data:([^;]+);base64/.exec(header ?? '')?.[1] ?? 'image/jpeg';
  const binary = atob(base64 ?? '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

/** architecture §5.3 — captures the visible tab and decodes it into a transferable `ImageBitmap`
 * in the host, which then hands it to the worker (the only context that touches raw pixels
 * beyond this decode step). Returns null on any failure (no active tab, permission denied,
 * `captureVisibleTab` throttled) — the step proceeds L0, never blocking on a capture. */
async function captureVisibleTabAsBitmap(): Promise<ImageBitmap | null> {
  try {
    const dataUrl = await browser.tabs.captureVisibleTab({ format: 'jpeg', quality: 80 });
    return await createImageBitmap(dataUrlToBlob(dataUrl));
  } catch {
    return null;
  }
}

// phase_5_measurement.md §16a's harness-integration gap, closed here: the eval harness needs a
// way to start a task and read back the resulting ledger from outside the panel's own UI, since
// Playwright drives pages, not clicks on a specific rendered button. Declared narrowly (two
// functions, no state exposed) rather than exposing the whole `Session` object. Only ever
// reachable from this side-panel document's own `window` — a fixture page runs in a completely
// separate tab/document and has no access to it, so this adds no new surface a hostile page could
// reach; it's the same trust boundary the panel's own click handlers already sit behind.
declare global {
  interface Window {
    __aegisRunTask?: (task: string, canaries?: readonly string[]) => Promise<void>;
    __aegisLedgerExport?: () => unknown[];
  }
}

function App() {
  // phase_ui_panel.md §4.2: everything the panel *shows* is one reducer (src/ui/store.ts); this
  // component keeps only what it *does* — the Session, the worker, capture, and the confirmation
  // promise's `resolve` (a function, which has no business in serialisable view state).
  const [model, dispatch] = useReducer(panelReducer, undefined, () => initialModel(loadStoredTab()));
  const panelState = model.panelState;
  const [session, setSession] = useState<Session | null>(null);
  const confirmResolveRef = useRef<((allowed: boolean) => void) | null>(null);
  // The last task's text, for "Run again" and for resuming after "Grant access" (U6). Kept in a ref,
  // not in the view model: the panel never needs to render it, and it is the user's own words.
  const lastRunRef = useRef<{ task: string; canaries?: readonly string[] } | null>(null);
  const [perceptionBackend, setPerceptionBackend] = useState<'webgpu' | 'wasm' | null>(null);
  // `null` = no model has loaded yet; the footer shows "—" rather than a made-up 0.0 MB (UX-6).
  const [modelsLoadedMB, setModelsLoadedMB] = useState<number | null>(null);
  const [memory, setMemory] = useState<MemoryReading | null>(null);
  const [settings, setSettings] = useState<SettingsValue>(() => defaultSettings(GATEWAY_URL, GATEWAY_TOKEN));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  // Bumped on every Settings save so the header re-checks the server immediately even when the URL
  // and token are unchanged (phase_ui_panel.md §5.5).
  const [settingsSavedAt, setSettingsSavedAt] = useState(0);
  const sessionRef = useRef<Session | null>(null);
  sessionRef.current = session;
  const contentPortRef = useRef<ContentPortClient | null>(null);
  // T-6.8, 2026-09-26: real, previously-undiscovered bug found while measuring NER profile L's
  // corpus recall — `handleStart` (below) is assigned to `window.__aegisRunTask` exactly once, via
  // an empty-deps effect (see that effect's own comment for why: `handleStart` must stay a stable
  // reference across renders). That comment reasoned `handleStart` "closes over only stable
  // setters and module-level constants" — true for `session`/`panelState`, but NOT for `settings`,
  // which the ORIGINAL, now-fixed code read directly from component state. Every render's
  // `handleStart` closure captured THAT render's `settings` — but only the FIRST render's
  // `handleStart` is ever installed as `window.__aegisRunTask`, so it permanently saw the
  // hardcoded defaults (`nerProfile: 'S'`, `backend: 'auto'`, ...) from before `loadSettings()`'s
  // async `browser.storage.local` read had even resolved. Invisible to a real user (human reaction
  // time to click "Run" is far longer than one storage read), but genuinely means NO settings
  // change has ever actually reached a task run when `__aegisRunTask` fires programmatically before
  // that read resolves — the eval harness's `--ner-profile L` measurement above always silently ran
  // against profile S regardless of what was written to storage.local. Fixed the same way
  // `sessionRef` already fixes the identical class of problem one line up: a ref `handleStart`
  // reads from, kept current on every render rather than closed over once.
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  useEffect(() => {
    loadSettings(browser.storage.local, defaultSettings(GATEWAY_URL, GATEWAY_TOKEN)).then((loaded) => {
      setSettings(loaded);
      applyDisplaySettings(loaded.theme, loaded.projectorMode);
    });
  }, []);

  useEffect(() => {
    applyDisplaySettings(settings.theme, settings.projectorMode);
  }, [settings.theme, settings.projectorMode]);

  useEffect(() => {
    if (!toastMessage) return;
    const id = setTimeout(() => setToastMessage(null), 2200);
    return () => clearTimeout(id);
  }, [toastMessage]);

  useEffect(() => {
    storeTab(model.activeTab);
  }, [model.activeTab]);

  // U2: header status comes from the gateway's own /readyz, not a hardcoded string. Polling is
  // paused while a task is live — each step's round trip already proves the server is there.
  const checkHealth = useCallback(
    () => createGatewayClient(settings.serverUrl, import.meta.env.BROWSER === 'firefox' ? 'firefox' : 'chrome', fetch, settings.accessToken).health(),
    [settings.serverUrl, settings.accessToken, settingsSavedAt],
  );
  const health = useHealth(checkHealth, isTaskLive(panelState));

  // Re-read memory on open and after each step; it is a snapshot, not a stream.
  useEffect(() => {
    readMemory().then(setMemory);
  }, [model.steps.length]);

  /** Settles the pending confirmation as denied. Called whenever the task ends: the reducer closes
   * the card then, which also removes the card's own 60 s timeout, so without this the Session
   * would await a promise that nothing can ever resolve — and `handleStart` would never reach its
   * worker/session cleanup. */
  function denyPendingConfirmation(): void {
    confirmResolveRef.current?.(false);
    confirmResolveRef.current = null;
  }

  function handleSessionEvent(event: SessionEvent, activeSession: Session): void {
    const ended = event.type === 'stopped' || event.type === 'done';
    if (ended) denyPendingConfirmation();
    // The `step` event does not carry its payload; the ledger does (design.md §8).
    const ledgerPayload = event.type === 'step' ? (activeSession.getLedger().latest()?.payload ?? null) : undefined;
    // The done card lists refs from the ledger, not the vault (cleared when the task ends).
    const ledgerRefs = ended ? distinctRefs(activeSession.getLedger().export().map((entry) => entry.payload)) : undefined;
    dispatch({ type: 'session', event, ledgerPayload, ledgerRefs, at: Date.now() });

    if (event.type === 'sanitized_preview' && settingsRef.current.debugOverlay) {
      const boxes: DebugOverlayBox[] = [
        ...event.payload.redactions.flatMap((r) =>
          r.boxes.map((box) => ({ box, label: `${r.entity} · ${r.class}`, kind: 'redacted' as const })),
        ),
        ...event.payload.unexplained.map((u) => ({ box: u.box, label: u.reason, kind: 'unanalysed' as const })),
      ];
      contentPortRef.current?.showDebugOverlay(boxes);
    } else if (ended) {
      contentPortRef.current?.clearOverlay();
    }
  }

  async function handleStart(task: string, canaries?: readonly string[]): Promise<void> {
    dispatch({ type: 'task_started', at: Date.now(), models: initialModelLoadList() });
    lastRunRef.current = { task, canaries };

    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url) {
      dispatch({ type: 'failed', code: 'NO_ACTIVE_TAB', at: Date.now() });
      return;
    }

    const origin = new URL(tab.url).origin;
    // A request outside a user gesture is rejected outright (Chrome throws), for example when the
    // eval harness starts the task. Fail closed into the permission card, whose button is a gesture.
    const permissionState = await ensureHostPermission(browser.permissions, origin).catch(() => 'denied' as const);
    if (permissionState === 'denied') {
      dispatch({ type: 'permission_needed', origin });
      return;
    }

    const gateway = createGatewayClient(settingsRef.current.serverUrl, import.meta.env.BROWSER === 'firefox' ? 'firefox' : 'chrome', fetch, settingsRef.current.accessToken);
    let created;
    try {
      created = await gateway.openSession();
    } catch {
      dispatch({ type: 'failed', code: 'GATEWAY_UNREACHABLE', at: Date.now() });
      return;
    }

    // Phase 4: one perception worker per task, matching the vault's own per-task lifetime
    // (design.md §8) — a fresh worker means a fresh model-registry/backend-probe cycle rather
    // than pixels or model state surviving across unrelated tasks.
    //
    // [Fixed, Phase 5] This `await` used to sit BETWEEN `contentPort`'s construction and
    // `newSession`'s assignment below, which left a real window where a graph message arriving
    // from the content script mid-`init()` called `newSession.onGraph(m)` while `newSession` was
    // still the forward-reference's `undefined` — a genuine race, not a hypothetical one: it fired
    // in this project's very first real end-to-end Playwright run against the built extension
    // (Phase 5's harness-integration work), which no unit test's fake, synchronous content port
    // could ever have hit. Moved here so every `await` between the forward-reference and the real
    // assignment is gone — see docs/HISTORY.md's Phase 5 entry.
    const perceptionClient = createPerceptionClient();
    try {
      const ready = await perceptionClient.init(
        settingsRef.current.backend,
        [FACE_MODEL_SPEC, OCR_DET_MODEL_SPEC, OCR_REC_EN_MODEL_SPEC, OCR_REC_DEVANAGARI_MODEL_SPEC, VIT_VISION_MODEL_SPEC],
        settingsRef.current.nerProfile,
        (progress) => dispatch({ type: 'model_progress', id: progress.id, state: progress.state, bytes: progress.bytes }),
      );
      setPerceptionBackend(ready.backend);
      setModelsLoadedMB(ready.loaded.reduce((sum, m) => sum + m.bytes, 0) / (1024 * 1024));
    } catch {
      // Model load or backend probe failed — T-4.2's AC: this disables the image path only
      // (`deps.perception` is still passed; `runPerceptionStep` calls `capture()` and `perceive()`
      // regardless, and a session with no usable face model still returns `timedOut` regions,
      // which the compositor leaves grey, never silently cleared).
      setPerceptionBackend('wasm');
      setModelsLoadedMB(null);
    }

    // design.md §18.3, T-6.9: the debug-only ablation switch. `import.meta.env.DEV` is Vite's own
    // build-mode flag (WXT wraps Vite) — a plain `wxt build`/`pnpm build` sets it `false`, so this
    // dynamic import (and `debug/ablations.ts` itself) never lands in a release bundle at all;
    // `test/unit/ablation-build.spec.ts` asserts that against the real built output, not just this
    // source line. Placed here, BEFORE the `newSession` forward-reference below, for the same
    // no-`await`-between-forward-reference-and-assignment reason `perceptionClient.init()` above
    // already has to be (see that block's own comment — a real race Phase 5 found and fixed).
    const ablationArm: AblationArm | undefined = import.meta.env.DEV
      ? await (await import('../../src/debug/ablations')).currentAblationArm(browser.storage.local)
      : undefined;

    const port = connectToTab(browser.tabs, tab.id);
    // Forward reference: ContentPortClient needs its handlers now, Session needs the constructed
    // ContentPortClient — see test/unit/session.spec.ts's buildSession() for the same pattern.
    // No `await` follows until `newSession` is actually assigned, by construction — see this
    // block's comment above for why that invariant matters.
    // eslint-disable-next-line prefer-const
    let newSession!: Session;
    const contentPort = new ContentPortClient(port, {
      onGraph: (m) => newSession.onGraph(m),
      onActionResult: (m) => newSession.onActionResult(m.actionId, m.ok, m.reason),
      onDisconnect: () => {
        contentPortRef.current = null;
        dispatch({ type: 'failed', code: null, at: Date.now() });
      },
    });
    contentPortRef.current = contentPort;

    newSession = new Session({
      contentPort,
      sendToGateway: (payload, signal) => gateway.sendStep(created.session_id, payload, signal),
      guardOrigin: origin,
      pageCategory: 'unknown',
      pageTitle: tab.title ?? '',
      onEvent: (event) => handleSessionEvent(event, newSession),
      // The card itself comes from the `confirmation_required` event that fires immediately
      // before this is called; only the resolver lives here.
      confirm: () =>
        new Promise<boolean>((resolve) => {
          confirmResolveRef.current = resolve;
        }),
      perception: {
        client: perceptionClient,
        capture: async () => {
          contentPort.clearOverlay();
          return captureVisibleTabAsBitmap();
        },
      },
      canaries,
      ablation: ablationArm,
      policy: applyAlwaysRedact(defaultPolicy, settingsRef.current.alwaysRedact),
    });

    setSession(newSession);
    dispatch({ type: 'state_set', state: 'running' });
    await newSession.start(task);
    await gateway.closeSession(created.session_id);
    perceptionClient.terminate(); // per-task lifetime — see the construction site's comment
    setPerceptionBackend(null);
  }

  function handleStop(): void {
    session?.cancel();
  }

  function runAgain(): void {
    const last = lastRunRef.current;
    if (last) void handleStart(last.task, last.canaries);
  }

  /** UI_DESIGN §6.2. Requests first, synchronously inside the click (see `requestHostPermission`),
   * then resumes the same task without a second click on Run. */
  function grantAccess(): void {
    const origin = model.permission?.origin;
    if (!origin) return;
    requestHostPermission(browser.permissions, origin).then(
      (granted) => (granted ? runAgain() : dispatch({ type: 'permission_refused' })),
      () => dispatch({ type: 'permission_refused' }),
    );
  }

  function exportLedger(): void {
    // `export()` is exactly what the eval harness reads (`__aegisLedgerExport`): placeholders,
    // counts and sanitized payloads, never a vault value (design.md §8).
    const entries = sessionRef.current?.getLedger().export();
    if (entries) downloadJson(ledgerFilename(new Date()), entries);
  }

  // Stable identity on purpose: ConfirmAction's 60 s countdown effect depends on `onDecide`, so a
  // handler recreated every render restarted the countdown on every step event.
  const handleConfirmDecision = useCallback((allowed: boolean): void => {
    confirmResolveRef.current?.(allowed);
    confirmResolveRef.current = null;
    dispatch({ type: 'confirm_decided' });
  }, []);

  // Installed once — `handleStart` closes over only stable setters and module-level constants,
  // never over a render's `session`/`panelState` snapshot, so a single assignment stays correct
  // across the whole panel's lifetime (see `sessionRef` above for the one value that DOES need to
  // stay current across renders).
  useEffect(() => {
    window.__aegisRunTask = handleStart;
    window.__aegisLedgerExport = () => sessionRef.current?.getLedger().export() ?? [];
    return () => {
      delete window.__aegisRunTask;
      delete window.__aegisLedgerExport;
    };
  }, []);

  if (settingsOpen) {
    const browserName = import.meta.env.BROWSER === 'firefox' ? 'firefox' : 'chrome';
    return (
      <Settings
        value={settings}
        entityTypes={SETTINGS_ENTITY_TYPES}
        taskRunning={isTaskLive(panelState)}
        onTestConnection={(url, token) => createGatewayClient(url, browserName, fetch, token).health()}
        onSave={(next) => {
          setSettings(next);
          applyDisplaySettings(next.theme, next.projectorMode);
          if (!next.debugOverlay) contentPortRef.current?.clearOverlay();
          saveSettings(browser.storage.local, next);
          setSettingsSavedAt(Date.now());
          setSettingsOpen(false);
          setToastMessage('Settings saved');
        }}
        onClose={() => setSettingsOpen(false)}
      />
    );
  }

  return (
    <PanelApp
      model={model}
      health={health}
      backend={perceptionBackend}
      modelsLoadedMB={modelsLoadedMB}
      memory={memory}
      showRawPayload={settings.showRawPayload || settings.projectorMode}
      toastMessage={toastMessage}
      onStart={handleStart}
      onStop={handleStop}
      onOpenSettings={() => setSettingsOpen(true)}
      onSelectTab={(tab) => dispatch({ type: 'tab_selected', tab })}
      onConfirmDecision={handleConfirmDecision}
      onViewBlocked={() => dispatch({ type: 'view_blocked' })}
      onRunAgain={runAgain}
      // The session already stopped with BLOCKED when the card appeared; nothing left to cancel.
      onDismissGuard={() => dispatch({ type: 'guard_dismissed' })}
      onGrantAccess={grantAccess}
      onCancelPermission={() => dispatch({ type: 'permission_cancelled' })}
      onReloadPanel={() => location.reload()}
      onExportLedger={exportLedger}
      onNewTask={() => dispatch({ type: 'new_task' })}
      onSelectStep={(stepId) => dispatch({ type: 'step_selected', stepId })}
      onUnredact={(ref, reason) => {
        // Only record it as un-redacted if the session actually accepted the ref.
        if (session?.unredact(ref, reason)) dispatch({ type: 'unredacted', ref });
      }}
    />
  );
}

render(<App />, document.getElementById('root')!);
