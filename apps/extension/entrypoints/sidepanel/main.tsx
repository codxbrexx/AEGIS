import './style.css';
import { render } from 'preact';
import { useCallback, useEffect, useReducer, useRef, useState } from 'preact/hooks';
import type { EntityType } from '@aegis/recognizers';
import { defaultPolicy } from '@aegis/policy';
import { ContentPortClient, connectToTab } from '../../src/host/port';
import { connectToLiveContent } from '../../src/host/content-connection';
import { ensureHostPermission, ensureTaskPermissions, listenForPermissionRevocation } from '../../src/host/platform/capabilities';
import { createGatewayClient, probeGatewayHealth, type GatewayClient } from '../../src/host/egress/gateway-client';
import { createAgentClient } from '../../src/host/egress/agent-client';
import { verifyApiKey } from '../../src/host/egress/model-client';
import { PROVIDERS, type ProviderId } from '../../src/host/egress/providers';
import { Session, type HistoryEntry, type SessionEvent } from '../../src/host/session';
import { forgetTask, loadDraft, loadTask, saveDraft, saveTask, stepsStarted, wasCutOff, type SavedTask } from '../../src/host/saved-task';
import { PerceptionClient } from '../../src/host/perception-client/client';
import {
  FACE_MODEL_SPEC,
  OCR_DET_MODEL_SPEC,
  OCR_REC_DEVANAGARI_MODEL_SPEC,
  OCR_REC_EN_MODEL_SPEC,
  PERCEPTION_MODELS,
  VIT_VISION_MODEL_SPEC,
} from '../../src/host/perception-client/model-specs';
import type { CaptureResult } from '../../src/host/capture/classify';
import { captureTargetTab, type CaptureTarget } from '../../src/host/capture/capture-tab';
import { createGatedCapture } from '../../src/host/capture/grant-gate';
import {
  activeApiKey,
  applyAlwaysRedact,
  defaultSettings,
  loadSettings,
  resolveModelConfig,
  saveSettings,
  type Settings as SettingsValue,
} from '../../src/host/settings/store';
import type { AblationArm } from '../../src/shared/ablation';
import { originOf, readInvocation, type GrantExplanation } from '../../src/shared/invocation';
import { isActionInvokedMessage } from '../../src/shared/messages';
import type { FromWorker } from '../../src/shared/worker-protocol';
import { App as PanelApp } from '../../src/ui/App';
import { Settings } from '../../src/ui/Settings';
import { downloadJson, ledgerFilename } from '../../src/ui/download';
import { readMemory, type MemoryReading } from '../../src/ui/memory';
import { applyRunLogEvent, EMPTY_RUN_LOG, type RunLog } from '../../src/ui/RunLog';
import { distinctRefs, initialModel, isTaskLive, panelReducer, type ModelLoadItem, type StageName } from '../../src/ui/store';
import { loadStoredTab, storeTab } from '../../src/ui/tab-storage';
import { applyDisplaySettings } from '../../src/ui/theme';
import { useHealth } from '../../src/ui/useHealth';

const RELEASE = import.meta.env.MODE === 'production';

const GATEWAY_URL = RELEASE ? '' : ((import.meta.env.VITE_GATEWAY_URL as string | undefined) ?? 'http://localhost:8787');
const GATEWAY_TOKEN = RELEASE ? '' : ((import.meta.env.VITE_GATEWAY_TOKEN as string | undefined) ?? 'dev-token');

const SETTINGS_ENTITY_TYPES = Object.keys(defaultPolicy.entityClass) as EntityType[];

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

const ROLE_NAME: Partial<Record<string, string>> = {
  face: 'YuNet',
  vit: 'CLIP',
  'ocr-det': 'OCR det',
  'ocr-rec': 'OCR rec',
};

const STATE_STAGE_MAP: Partial<Record<string, StageName>> = {
  OBSERVE: 'observe',
  OBSERVING: 'observe',
  PERCEIVE: 'perceive',
  PERCEIVING: 'perceive',
  SANITIZE: 'sanitize',
  SANITIZING: 'sanitize',
  GUARD: 'guard',
  GUARDING: 'guard',
  SERVER: 'server',
  PLANNING: 'server',
  VALIDATE: 'validate',
  VALIDATING: 'validate',
  ACT: 'act',
  ACTING: 'act',
};

function createPerceptionClient(): PerceptionClient {
  return new PerceptionClient(() => new Worker(new URL('../../src/perception/worker.ts', import.meta.url), { type: 'module' }));
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(',');
  const mime = /data:([^;]+);base64/.exec(header ?? '')?.[1] ?? 'image/jpeg';
  const binary = atob(base64 ?? '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

async function captureTabAsBitmap(target: CaptureTarget): Promise<CaptureResult> {
  const captured = await captureTargetTab({ get: (id) => browser.tabs.get(id), captureVisibleTab: (w, o) => browser.tabs.captureVisibleTab(w, o) }, target);
  if (!captured.ok) {
    let invocation: unknown;
    try {
      invocation = await readInvocation(browser.storage.session, target.tabId);
    } catch {
      invocation = 'unreadable';
    }
    console.warn('[aegis] capture failed', { reason: captured.reason, chromeError: captured.detail, ...captured.diag, invocation });
    return { ok: false, reason: captured.reason, detail: captured.detail };
  }
  try {
    return { ok: true, bitmap: await createImageBitmap(dataUrlToBlob(captured.dataUrl)) };
  } catch {
    return { ok: false, reason: 'decode' };
  }
}

function waitForTabComplete(tabId: number, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    let finished = false;
    const listener = (id: number, info: { status?: string }): void => {
      if (id === tabId && info.status === 'complete') finish(true);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    function finish(ok: boolean): void {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      browser.tabs.onUpdated.removeListener(listener);
      resolve(ok);
    }
    browser.tabs.onUpdated.addListener(listener);
    browser.tabs.get(tabId).then(
      (t) => {
        if (t.status === 'complete') finish(true);
      },
      () => finish(false),
    );
  });
}

function waitForLoadStart(tabId: number, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const listener = (id: number, info: { status?: string }): void => {
      if (id === tabId && info.status === 'loading') finish(true);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    function finish(started: boolean): void {
      clearTimeout(timer);
      browser.tabs.onUpdated.removeListener(listener);
      resolve(started);
    }
    browser.tabs.onUpdated.addListener(listener);
  });
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const LOAD_START_GRACE_MS = 600;
const PAINT_MS = 150;
const PAGE_LOAD_TIMEOUT_MS = 2500;
const GATEWAY_OPEN_ATTEMPTS = 6;
const ATTACH_DEADLINE_MS = 60_000;
const WEB_PAGE = /^https?:\/\//;
const SAVE_EVERY_MS = 400;

type InjectableFiles = NonNullable<Parameters<typeof browser.scripting.executeScript>[0]['files']>;

async function injectContentScript(tabId: number): Promise<void> {
  const files = browser.runtime.getManifest().content_scripts?.flatMap((cs) => cs.js ?? []) ?? [];
  if (files.length === 0) throw new Error('no content script declared');
  await browser.scripting.executeScript({ target: { tabId, allFrames: true }, files: files as InjectableFiles });
}

declare global {
  interface Window {
    __aegisRunTask?: (task: string, canaries?: readonly string[], targetTabId?: number, resume?: SavedTask) => Promise<void>;
    __aegisLedgerExport?: () => unknown[];
  }
}

function browserRegion(): string | undefined {
  for (const tag of navigator.languages ?? [navigator.language]) {
    const region = /^[a-z]{2,3}-([A-Z]{2})\b/.exec(tag)?.[1];
    if (region) return region;
  }
  return undefined;
}

function describeStop(reason: string, detail: string | undefined, provider: string): string {
  if (detail?.includes('upstream_auth')) return `API_KEY_REJECTED - ${provider} refused your API key (revoked, mistyped or from another account). Open Settings and enter a valid key.`;
  if (detail?.includes('upstream_quota_day')) return `DAILY_LIMIT_REACHED - today's free requests on ${provider} are used up for every model AEGIS can use there. Switch provider in Settings, or Run again tomorrow.`;
  if (detail?.includes('upstream_429')) return `${reason}: ${detail} - your ${provider} free-tier limit is used up for now; wait, or switch provider in Settings, then Run again`;
  return detail ? `${reason}: ${detail}` : reason;
}

function stopReasonCode(reason: string, detail: string | undefined): string {
  if (detail?.includes('upstream_auth')) return 'API_KEY_REJECTED';
  if (detail?.includes('upstream_quota_day')) return 'DAILY_LIMIT_REACHED';
  return reason;
}

function waitForTabVisible(tabId: number, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (visible: boolean) => {
      if (done) return;
      done = true;
      browser.tabs.onActivated.removeListener(onActivated);
      browser.tabs.onRemoved.removeListener(onRemoved);
      signal.removeEventListener('abort', onAbort);
      resolve(visible);
    };
    const onActivated = (info: { tabId: number }) => {
      if (info.tabId === tabId) finish(true);
    };
    const onRemoved = (id: number) => {
      if (id === tabId) finish(false);
    };
    const onAbort = () => finish(false);
    browser.tabs.onActivated.addListener(onActivated);
    browser.tabs.onRemoved.addListener(onRemoved);
    signal.addEventListener('abort', onAbort, { once: true });
    browser.tabs.get(tabId).then(
      (t) => {
        if (t.active) finish(true);
      },
      () => finish(false),
    );
  });
}

interface PerceptionHandle {
  key: string;
  client: PerceptionClient;
  ready: Promise<Extract<FromWorker, { t: 'ready' }> | null>;
}

function App() {
  const [model, dispatch] = useReducer(panelReducer, undefined, () => initialModel(loadStoredTab()));
  const panelState = model.panelState;
  const [runLog, setRunLog] = useState<RunLog>(EMPTY_RUN_LOG);
  const [session, setSession] = useState<Session | null>(null);
  const [grantRequest, setGrantRequest] = useState<{ explanation: GrantExplanation; settle: (outcome: 'retry' | 'cancelled') => void } | null>(null);
  const [confirmResolveState, setConfirmResolveState] = useState<((allowed: boolean) => void) | null>(null);
  const [questionRequest, setQuestionRequest] = useState<{ question: string; resolve: (answer: string | null) => void } | null>(null);
  const [userWait, setUserWait] = useState<string | null>(null);
  const [errorDetail, setErrorDetail] = useState<string | null>(null);
  const [currentTask, setCurrentTask] = useState<{ text: string; startedAt: number } | null>(null);
  const [perceptionBackend, setPerceptionBackend] = useState<'webgpu' | 'wasm' | null>(null);
  const [modelsLoadedMB, setModelsLoadedMB] = useState<number | null>(null);
  const [memory, setMemory] = useState<MemoryReading | null>(null);
  const [settings, setSettings] = useState<SettingsValue>(() => defaultSettings(GATEWAY_URL, GATEWAY_TOKEN));
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSavedAt, setSettingsSavedAt] = useState(0);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [keyJustSaved, setKeyJustSaved] = useState(false);

  const sessionRef = useRef<Session | null>(null);
  sessionRef.current = session;
  const pickedModel = useRef<string | undefined>(undefined);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const perceptionRef = useRef<PerceptionHandle | null>(null);
  const taskAbortRef = useRef<AbortController | null>(null);
  const allSitesDeclinedRef = useRef(false);
  const confirmResolveRef = useRef(confirmResolveState);
  confirmResolveRef.current = confirmResolveState;
  const questionRef = useRef(questionRequest);
  questionRef.current = questionRequest;
  const grantRef = useRef(grantRequest);
  grantRef.current = grantRequest;
  const lastRunRef = useRef<{ task: string; canaries?: readonly string[] } | null>(null);
  const stepIndexRef = useRef(1);

  const savedTaskReadyRef = useRef(false);
  const [resumable, setResumable] = useState<SavedTask | null>(null);
  const startedRef = useRef(false);
  const taskTargetRef = useRef<CaptureTarget | null>(null);
  const priorHistoryRef = useRef<HistoryEntry[]>([]);
  const pendingSaveRef = useRef<SavedTask | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [draft, setDraft] = useState('');
  const draftTouchedRef = useRef(false);

  function changeDraft(text: string): void {
    draftTouchedRef.current = true;
    setDraft(text);
    browser.windows
      .getCurrent()
      .then((win) => (win.id === undefined ? undefined : saveDraft(browser.storage.session, win.id, text)))
      .catch((err: unknown) => console.error('[aegis] saving the draft', err));
  }

  function flushSave(): void {
    if (saveTimerRef.current !== null) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = null;
    const pending = pendingSaveRef.current;
    pendingSaveRef.current = null;
    if (pending) {
      browser.windows
        .getCurrent()
        .then((win) => (win.id === undefined ? undefined : saveTask(browser.storage.session, win.id, pending)))
        .catch((err: unknown) => console.error('[aegis] saving the task', err));
    }
  }

  function restoreTask(saved: SavedTask): void {
    const restoredState = wasCutOff(saved.state) ? 'interrupted' : saved.state;
    setCurrentTask({ text: saved.task, startedAt: saved.startedAt });
    setRunLog(saved.log);
    setErrorDetail(saved.errorMessage);
    for (const step of saved.log.steps) {
      if (step.payload) dispatch({ type: 'session', event: { type: 'sanitized_preview', payload: step.payload } });
      if (step.record) dispatch({ type: 'session', event: { type: 'step', step: step.record }, ledgerPayload: step.payload });
    }
    if (restoredState === 'interrupted') {
      dispatch({ type: 'state_set', state: 'interrupted' });
      setResumable({ ...saved, state: 'interrupted' });
    } else if (restoredState === 'done') {
      dispatch({ type: 'session', event: { type: 'done', summary: saved.log.result?.kind === 'done' ? saved.log.result.text : undefined }, at: Date.now() });
    } else if (restoredState === 'error') {
      dispatch({ type: 'failed', code: null, at: Date.now() });
    }
    taskTargetRef.current = { tabId: saved.tabId, origin: '' };
    priorHistoryRef.current = saved.history;
  }

  useEffect(() => {
    if (!savedTaskReadyRef.current || !currentTask) return;
    pendingSaveRef.current = {
      version: 1,
      task: currentTask.text,
      startedAt: currentTask.startedAt,
      tabId: taskTargetRef.current?.tabId ?? -1,
      state: panelState,
      errorMessage: errorDetail,
      log: runLog,
      history: sessionRef.current?.getHistory() ?? priorHistoryRef.current,
    };
    saveTimerRef.current ??= setTimeout(flushSave, SAVE_EVERY_MS);
  }, [currentTask, runLog, panelState, errorDetail]);

  useEffect(() => {
    void loadSettings(browser.storage.local, defaultSettings(GATEWAY_URL, GATEWAY_TOKEN)).then((loaded) => {
      settingsRef.current = loaded;
      setSettings(loaded);
      setSettingsLoaded(true);
      applyDisplaySettings(loaded.theme, loaded.projectorMode);
    });
    void browser.windows
      .getCurrent()
      .then(async (win) => {
        if (win.id === undefined || !browser.storage.session) return;
        const [saved, savedDraft] = await Promise.all([loadTask(browser.storage.session, win.id), loadDraft(browser.storage.session, win.id)]);
        savedTaskReadyRef.current = true;
        if (savedDraft && !draftTouchedRef.current) setDraft(savedDraft);
        if (saved && !startedRef.current) restoreTask(saved);
      })
      .catch((err: unknown) => console.error('[aegis] restoring the task', err));
    const onUnload = () => {
      flushSave();
      perceptionRef.current?.client.terminate();
    };
    window.addEventListener('pagehide', onUnload);
    return () => window.removeEventListener('pagehide', onUnload);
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

  const useOwnKey = RELEASE || activeApiKey(settings) !== '';
  const checkHealth = useCallback(
    () => (RELEASE ? Promise.resolve('ok' as const) : probeGatewayHealth(settings.serverUrl, fetch, settings.accessToken)),
    [settings.serverUrl, settings.accessToken, settingsSavedAt],
  );
  const health = useHealth(checkHealth, useOwnKey || isTaskLive(panelState));

  useEffect(() => {
    void readMemory().then(setMemory);
  }, [model.steps.length]);

  function ensurePerception(current: SettingsValue): PerceptionHandle {
    const profile: 'S' | 'L' = RELEASE ? 'S' : current.nerProfile;
    const key = `${current.backend}|${profile}`;
    const existing = perceptionRef.current;
    if (existing && existing.key === key) return existing;
    existing?.client.terminate();
    const client = createPerceptionClient();
    client.onProblem((problem) => {
      console.error('[aegis] perception worker problem', problem);
    });
    const ready = client
      .init(current.backend, PERCEPTION_MODELS, profile)
      .then(
        (info) => {
          for (const loaded of info.loaded) {
            dispatch({ type: 'model_progress', id: loaded.id, state: 'loaded', bytes: loaded.bytes });
          }
          for (const failed of info.failed) {
            dispatch({ type: 'model_progress', id: failed.id, state: 'failed' });
          }
          setPerceptionBackend(info.backend);
          setModelsLoadedMB(info.loaded.reduce((sum, m) => sum + m.bytes, 0) / (1024 * 1024));
          console.info('[aegis] perception backend', info.backend, {
            adapter: info.adapterInfo,
            webgpuRejected: info.webgpuRejected,
            models: info.loaded.map((m) => ({ role: m.role, provider: m.provider, probeMs: m.probeMs })),
          });
          if (info.failed.length > 0) console.error('[aegis] perception models failed to load', info.failed);
          return info;
        },
        (err: unknown) => {
          console.error('[aegis] perception init failed', err);
          setPerceptionBackend(null);
          setModelsLoadedMB(null);
          return null;
        },
      );
    const handle = { key, client, ready };
    perceptionRef.current = handle;
    return handle;
  }

  useEffect(() => {
    if (settingsLoaded) ensurePerception(settings);
  }, [settingsLoaded, settings.backend, settings.nerProfile]);

  function note(text: string): void {
    setRunLog((prev) => applyRunLogEvent(prev, { type: 'note', text }));
  }

  function handleSessionEvent(event: SessionEvent, activeSession: Session | null): void {
    setRunLog((prev) => applyRunLogEvent(prev, event));
    const ended = event.type === 'stopped' || event.type === 'done';
    if (ended) {
      confirmResolveRef.current?.(false);
      confirmResolveRef.current = null;
      setConfirmResolveState(null);
    }

    if (event.type === 'state') {
      const stage = STATE_STAGE_MAP[String(event.state)];
      if (stage) {
        if (stage === 'observe' && model.live && model.live.stage !== null && model.live.outcome !== null) {
          stepIndexRef.current += 1;
        }
        dispatch({ type: 'session', event: { type: 'stage', stage, stepIndex: stepIndexRef.current, maxSteps: 30, at: Date.now() }, at: Date.now() });
      }
    }

    const ledgerPayload = event.type === 'step' ? (activeSession?.getLedger().latest()?.payload ?? null) : undefined;
    const ledgerRefs = ended && activeSession ? distinctRefs(activeSession.getLedger().export().map((entry) => entry.payload)) : undefined;
    dispatch({ type: 'session', event, ledgerPayload, ledgerRefs, at: Date.now() });

    if (event.type === 'step') {
      stepIndexRef.current = event.step.stepIndex + 1;
      console.info('[aegis] step timings', event.step.stepId, JSON.stringify(Object.fromEntries(Object.entries(event.step.stageTimings).map(([k, v]) => [k, Math.round(v)]))));
    } else if (event.type === 'perception') {
      setUserWait(null);
      const d = event.status.diagnostics;
      if (d) {
        console.info(
          '[aegis] perception timings',
          event.stepId,
          JSON.stringify({
            total: Math.round(d.ms.total),
            face: Math.round(d.ms.face),
            vit: Math.round(d.ms.vit),
            ocr: Math.round(d.ms.ocr),
            screenLabel: Math.round(d.ms.screenLabel),
            crops: d.regions.length,
            cached: d.cachedRegions ?? 0,
            backend: d.backend,
          }),
        );
      }
    } else if (event.type === 'done') {
      setUserWait(null);
    } else if (event.type === 'waiting_user') {
      setUserWait(event.detail ?? 'AEGIS is waiting for you on the page');
    } else if (event.type === 'plan') {
      setUserWait(null);
    } else if (event.type === 'recovering') {
      console.warn('[aegis] recovering', event.what, event.detail);
    } else if (event.type === 'stopped') {
      setUserWait(null);
      setQuestionRequest(null);
      setGrantRequest(null);
      const providerLabel = PROVIDERS[settingsRef.current.provider].label.replace(/ \(.*\)$/, '');
      if (event.reason !== 'CANCELLED') {
        const msg = describeStop(event.reason, event.detail, providerLabel);
        setErrorDetail(msg);
        const mappedCode = stopReasonCode(event.reason, event.detail);
        if (mappedCode !== event.reason) dispatch({ type: 'failed', code: mappedCode, at: Date.now() });
      }
    }
  }

  async function handleStart(task: string, canaries?: readonly string[], targetTabId?: number, resume?: SavedTask): Promise<void> {
    setErrorDetail(null);
    const current = settingsRef.current;
    const apiKey = activeApiKey(current);
    const providerName = PROVIDERS[current.provider].label.replace(/ \(.*\)$/, '');
    if (RELEASE && !apiKey) {
      dispatch({ type: 'failed', code: 'API_KEY_MISSING', at: Date.now() });
      setErrorDetail(`Add your free ${providerName} API key first, then Run again.`);
      return;
    }

    startedRef.current = true;
    sessionRef.current = null;
    setSession(null);
    lastRunRef.current = { task, canaries };
    stepIndexRef.current = resume ? stepsStarted(resume.log) + 1 : 1;
    priorHistoryRef.current = resume?.history ?? [];
    taskTargetRef.current = resume ? { tabId: resume.tabId, origin: '' } : null;
    if (!resume) {
      setResumable(null);
      setRunLog(EMPTY_RUN_LOG);
      dispatch({ type: 'task_started', at: Date.now(), models: initialModelLoadList() });
    } else {
      dispatch({ type: 'state_set', state: 'running' });
    }
    setCurrentTask({ text: task, startedAt: Date.now() });

    const taskAbort = new AbortController();
    taskAbortRef.current = taskAbort;

    const [tab] = targetTabId !== undefined ? [await browser.tabs.get(targetTabId).catch(() => undefined)] : await browser.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url) {
      dispatch({ type: 'failed', code: 'NO_ACTIVE_TAB', at: Date.now() });
      return;
    }
    if (!WEB_PAGE.test(tab.url)) {
      dispatch({ type: 'failed', code: 'UNSUPPORTED_PAGE', at: Date.now() });
      setErrorDetail('AEGIS runs on http(s) web pages, not chrome://, Web Store, PDF viewer, or file:// tabs.');
      return;
    }

    const origin = new URL(tab.url).origin;
    if (resume) note(`Resumed after the panel was closed: continuing after step ${stepsStarted(resume.log)}`);
    note(`AEGIS build ${import.meta.env.VITE_AEGIS_BUILD ?? 'unknown'} UTC`);
    note(`Task "${task}" on ${origin}`);

    const permissions = await ensureTaskPermissions(browser.permissions, origin, !allSitesDeclinedRef.current);
    if (permissions.state === 'denied') {
      dispatch({ type: 'permission_needed', origin });
      return;
    }
    if (!permissions.allSites) allSitesDeclinedRef.current = true;
    note(
      permissions.allSites
        ? 'Site access: all sites (the task can move to other sites by itself)'
        : 'Site access: this site only - a tab the task opens on another site needs a click on the AEGIS icon there (allow "all sites" to avoid this)',
    );

    if (tab.status === 'loading') {
      note('Waiting for the page to finish loading');
      await waitForTabComplete(tab.id, PAGE_LOAD_TIMEOUT_MS);
      await sleep(PAINT_MS);
    }

    const connection = await connectToLiveContent(tab.id, {
      connect: (id) => connectToTab(browser.tabs, id),
      inject: injectContentScript,
      lastErrorMessage: () => browser.runtime.lastError?.message,
    });
    if (!connection.ok) {
      if (connection.reason === 'inject-failed') console.warn('[aegis] content script injection failed', connection.detail);
      dispatch({ type: 'failed', code: 'PAGE_NOT_CONNECTED', at: Date.now() });
      setErrorDetail('Click the AEGIS toolbar icon while this tab is in front (or reload the page), then Run again.');
      return;
    }
    const port = connection.port;
    note('Connected to the page');
    let currentPort = port;
    const target: CaptureTarget = { tabId: tab.id, origin };
    taskTargetRef.current = target;
    const taskTabs: number[] = [tab.id];

    const startWithOwnKey = RELEASE || apiKey !== '';
    let lastStepId = 's-0';
    const modelConfig = resolveModelConfig(current, RELEASE);
    const gateway: GatewayClient = startWithOwnKey
      ? createAgentClient(
          modelConfig,
          {
            onModelSwitch: (from, to) => {
              const label = (id: string) => PROVIDERS[modelConfig.provider].models.find((m) => m.id === id)?.label.replace(/ \(.*\)$/, '') ?? id;
              note(`Today's free requests for ${label(from)} are used up: continuing with ${label(to)}`);
            },
          },
          (commentary) => handleSessionEvent({ type: 'commentary', stepId: lastStepId, ...commentary }, sessionRef.current),
          browserRegion(),
        )
      : createGatewayClient(current.serverUrl, import.meta.env.BROWSER === 'firefox' ? 'firefox' : 'chrome', fetch, current.accessToken);

    let created: Awaited<ReturnType<typeof gateway.openSession>> | undefined;
    let openStatus: string | undefined;
    for (let attempt = 0; attempt < GATEWAY_OPEN_ATTEMPTS; attempt++) {
      try {
        created = await gateway.openSession();
        break;
      } catch (err) {
        openStatus = /SESSION_OPEN_FAILED: (\d+)/.exec(err instanceof Error ? err.message : '')?.[1];
        if (openStatus === '401' || openStatus === '403') break;
        if (attempt < GATEWAY_OPEN_ATTEMPTS - 1) {
          const waitMs = Math.min(8000, 1000 * 2 ** attempt);
          note(`Gateway not answering (${openStatus ? `HTTP ${openStatus}` : 'unreachable'}): trying again in ${Math.round(waitMs / 1000)} s`);
          await sleep(waitMs);
        }
      }
    }
    if (!created) {
      const code = openStatus === '401' || openStatus === '403' ? 'GATEWAY_REJECTED_TOKEN' : 'GATEWAY_UNREACHABLE';
      dispatch({ type: 'failed', code, at: Date.now() });
      setErrorDetail(
        code === 'GATEWAY_REJECTED_TOKEN'
          ? 'The access token in Settings must match the gateway AEGIS_TOKEN.'
          : openStatus
            ? `Gateway returned HTTP ${openStatus}.`
            : `Gateway not reachable at ${current.serverUrl}.`,
      );
      port.disconnect?.();
      return;
    }

    let gatewaySessionId = created.session_id;
    note(startWithOwnKey ? `Model: ${created.model} on ${providerName} (your API key)` : `Gateway session opened at ${current.serverUrl} (${created.mode} model)`);

    const perception = ensurePerception(current);
    if (!perception.client.isReady()) note('Loading the local vision models (first run on this panel)');
    const ready = await perception.ready;
    if (ready) {
      note(
        `Local models on ${ready.backend}: ${ready.loaded.map((m) => `${ROLE_NAME[m.role] ?? m.role} (${m.provider})`).join(', ')}` +
          `${ready.failed.length > 0 ? `; failed: ${ready.failed.map((f) => f.role).join(', ')}` : ''}`,
      );
    } else {
      note('Local vision models failed to start: retrying on every step (nothing is sent without a redacted screenshot)');
    }

    const ablationArm: AblationArm | undefined = import.meta.env.DEV
      ? await (await import('../../src/debug/ablations')).currentAblationArm(browser.storage.local)
      : undefined;

    // eslint-disable-next-line prefer-const
    let newSession!: Session;
    const wirePort = (hostPort: typeof port) =>
      new ContentPortClient(hostPort, {
        onGraph: (m) => hostPort === currentPort && newSession.onGraph(m),
        onActionResult: (m) => hostPort === currentPort && newSession.onActionResult(m.actionId, m.ok, m.reason, m.openUrl),
        onSettled: (m) => hostPort === currentPort && newSession.onSettled(m.actionId),
        onDisconnect: () => {
          void browser.runtime.lastError;
          if (hostPort === currentPort) newSession.onContentDisconnected();
        },
      });
    const contentPort = wirePort(port);

    const attachTab = async (tabId: number, what: string, loadWaitMs: number) => {
      const deadline = Date.now() + ATTACH_DEADLINE_MS;
      if (loadWaitMs > 0) {
        await sleep(150);
        await waitForTabComplete(tabId, loadWaitMs);
      }
      for (let attempt = 0; Date.now() < deadline && !taskAbort.signal.aborted; attempt++) {
        await sleep(attempt === 0 ? PAINT_MS : 1000);
        const next = await browser.tabs.get(tabId).catch(() => null);
        if (!next) return null;
        if (!next.url || !WEB_PAGE.test(next.url)) {
          if (next.status === 'loading') continue;
          return null;
        }
        const nextOrigin = new URL(next.url).origin;
        if (!(await browser.permissions.contains({ origins: [`${nextOrigin}/*`] }))) return null;
        const reconnected = await connectToLiveContent(tabId, {
          connect: (id) => connectToTab(browser.tabs, id),
          inject: injectContentScript,
          lastErrorMessage: () => browser.runtime.lastError?.message,
        });
        if (!reconnected.ok) continue;
        currentPort.disconnect?.();
        currentPort = reconnected.port;
        target.tabId = tabId;
        if (!taskTabs.includes(tabId)) taskTabs.push(tabId);
        target.origin = nextOrigin;
        note(`${what}: ${nextOrigin}`);
        return { contentPort: wirePort(reconnected.port), origin: nextOrigin, title: next.title ?? '' };
      }
      return null;
    };

    const reconnect = () => attachTab(target.tabId, 'page changed', 0);
    let openedTabId: number | null = null;
    const onTabCreated = (createdTab: { id?: number; openerTabId?: number }): void => {
      if (createdTab.id !== undefined && createdTab.openerTabId === target.tabId) openedTabId = createdTab.id;
    };
    browser.tabs.onCreated.addListener(onTabCreated);

    const runNavigation = async (trigger: () => Promise<unknown>) => {
      const started = waitForLoadStart(target.tabId, 3000);
      await trigger();
      await started;
    };

    const browserControl = {
      navigate: (url: string) => runNavigation(() => browser.tabs.update(target.tabId, { url })),
      openTab: async (url: string) => {
        const { windowId } = await browser.tabs.get(target.tabId);
        const opened = await browser.tabs.create({ url, openerTabId: target.tabId, windowId, active: true });
        if (opened.id !== undefined) openedTabId = opened.id;
      },
      goBack: () => runNavigation(() => browser.tabs.goBack(target.tabId)),
      goForward: () => runNavigation(() => browser.tabs.goForward(target.tabId)),
      reload: () => runNavigation(() => browser.tabs.reload(target.tabId)),
      waitForPageReady: async () => {
        await sleep(LOAD_START_GRACE_MS);
        await waitForTabComplete(target.tabId, PAGE_LOAD_TIMEOUT_MS);
        await sleep(PAINT_MS);
      },
      listTabs: async () => {
        const live: { title: string; current: boolean }[] = [];
        for (const id of [...taskTabs]) {
          const t = await browser.tabs.get(id).catch(() => null);
          if (!t) {
            taskTabs.splice(taskTabs.indexOf(id), 1);
            continue;
          }
          live.push({ title: t.title ?? '', current: id === target.tabId });
        }
        return live;
      },
      switchTab: async (index: number) => {
        const tabId = taskTabs[index - 1];
        if (tabId === undefined) return null;
        const exists = await browser.tabs.update(tabId, { active: true }).then(
          () => true,
          () => false,
        );
        if (!exists) return null;
        return attachTab(tabId, 'switched to tab', PAGE_LOAD_TIMEOUT_MS);
      },
      closeTab: async (index: number) => {
        const tabId = taskTabs[index - 1];
        if (tabId === undefined || tabId === target.tabId) return false;
        await browser.tabs.remove(tabId).catch(() => undefined);
        taskTabs.splice(taskTabs.indexOf(tabId), 1);
        return true;
      },
    };

    const followOpenedTab = async () => {
      const tabId = openedTabId;
      openedTabId = null;
      if (tabId === null) return null;
      return attachTab(tabId, 'the action opened a new tab', PAGE_LOAD_TIMEOUT_MS);
    };

    const captureWhenVisible = async (): Promise<CaptureResult> => {
      const visibleNow = await browser.tabs.get(target.tabId).then(
        (t) => t.active,
        () => false,
      );
      if (!visibleNow) {
        setUserWait("Paused: AEGIS can only see the task's tab while it is in front. Switch back to that tab and it continues by itself.");
        const visible = await waitForTabVisible(target.tabId, taskAbort.signal);
        setUserWait(null);
        if (!visible) return { ok: false, reason: 'not-visible' };
        await sleep(250);
      }
      return captureTabAsBitmap(target);
    };

    newSession = new Session({
      contentPort,
      sendToGateway: (payload, signal) => {
        lastStepId = payload.step_id;
        return gateway.sendStep(gatewaySessionId, payload, signal);
      },
      pageQueries: true,
      reopenSession: async () => {
        const reopened = await gateway.openSession();
        gatewaySessionId = reopened.session_id;
        note('Model session re-opened');
      },
      askUser: (question) =>
        new Promise<string | null>((resolve) => {
          setQuestionRequest({ question, resolve });
          dispatch({ type: 'state_set', state: 'awaiting-user' });
        }),
      guardOrigin: origin,
      pageCategory: 'unknown',
      pageTitle: tab.title ?? '',
      onEvent: (event) => handleSessionEvent(event, newSession),
      confirm: () =>
        new Promise<boolean>((resolve) => {
          confirmResolveRef.current = resolve;
          setConfirmResolveState(() => resolve);
        }),
      perception: {
        client: perception.client,
        capture: createGatedCapture({
          capture: captureWhenVisible,
          readInvocation: () => readInvocation(browser.storage.session, target.tabId),
          currentOrigin: () =>
            browser.tabs.get(target.tabId).then(
              (t) => originOf(t.url),
              () => null,
            ),
          onInvoked: (cb) => {
            const listener = (message: unknown): undefined => {
              if (isActionInvokedMessage(message) && message.tabId === target.tabId) cb();
            };
            browser.runtime.onMessage.addListener(listener);
            return () => browser.runtime.onMessage.removeListener(listener);
          },
          prompt: (explanation, settle) => {
            setGrantRequest({ explanation, settle });
            dispatch({ type: 'state_set', state: 'awaiting-grant' });
            return () => {
              setGrantRequest(null);
              dispatch({ type: 'state_set', state: 'running' });
            };
          },
          now: () => Date.now(),
          sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
        }),
      },
      promptProfile: PROVIDERS[current.provider].profile,
      ner: !RELEASE && current.nerProfile === 'L',
      canaries,
      reconnect,
      followOpenedTab,
      browser: browserControl,
      ablation: ablationArm,
      policy: applyAlwaysRedact(defaultPolicy, current.alwaysRedact),
      resume: resume ? { history: resume.history, stepsDone: stepsStarted(resume.log) } : undefined,
    });

    let revocationActive = true;
    listenForPermissionRevocation(
      { addMessageListener: (cb) => browser.runtime.onMessage.addListener((m: unknown) => void (revocationActive && cb(m))) },
      () => (permissions.allSites ? null : target.origin),
      () => newSession.abort('PAGE_DISCONNECTED', 'site access was removed'),
    );

    sessionRef.current = newSession;
    setSession(newSession);
    setResumable(null);
    dispatch({ type: 'state_set', state: 'running' });
    note('Task started');
    try {
      await newSession.start(task);
    } catch (err) {
      console.error('[aegis] task failed', err);
      dispatch({ type: 'failed', code: 'INTERNAL_ERROR', at: Date.now() });
      setErrorDetail('INTERNAL_ERROR - see the panel console');
    } finally {
      revocationActive = false;
      taskAbort.abort();
      if (taskAbortRef.current === taskAbort) taskAbortRef.current = null;
      browser.tabs.onCreated.removeListener(onTabCreated);
      currentPort.disconnect?.();
      await gateway.closeSession(gatewaySessionId).catch(() => undefined);
      perception.client.reset();
      setUserWait(null);
    }
  }

  function handleStop(): void {
    grantRef.current?.settle('cancelled');
    confirmResolveRef.current?.(false);
    confirmResolveRef.current = null;
    setConfirmResolveState(null);
    questionRef.current?.resolve(null);
    setGrantRequest(null);
    setQuestionRequest(null);
    setUserWait(null);
    taskAbortRef.current?.abort();
    sessionRef.current?.cancel();
  }

  function runAgain(): void {
    const last = lastRunRef.current;
    if (last) void handleStart(last.task, last.canaries);
  }

  async function handleResume(): Promise<void> {
    const saved = resumable;
    if (!saved) return;
    const tabAlive = saved.tabId >= 0 && (await browser.tabs.get(saved.tabId).then(() => true, () => false));
    await handleStart(saved.task, undefined, tabAlive ? saved.tabId : undefined, saved);
  }

  function handleDismissSaved(): void {
    pendingSaveRef.current = null;
    if (saveTimerRef.current !== null) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = null;
    browser.windows
      .getCurrent()
      .then((win) => (win.id === undefined ? undefined : forgetTask(browser.storage.session, win.id)))
      .catch(() => undefined);
    setResumable(null);
    setCurrentTask(null);
    setRunLog(EMPTY_RUN_LOG);
    setErrorDetail(null);
    dispatch({ type: 'new_task' });
  }

  const handleConfirmDecision = useCallback((allowed: boolean): void => {
    confirmResolveRef.current?.(allowed);
    confirmResolveRef.current = null;
    setConfirmResolveState(null);
    dispatch({ type: 'confirm_decided' });
  }, []);

  function handleAnswer(answer: string | null): void {
    questionRequest?.resolve(answer);
    setQuestionRequest(null);
    dispatch({ type: 'ask_answered' });
  }

  function grantAccess(): void {
    const origin = model.permission?.origin;
    if (!origin) return;
    ensureHostPermission(browser.permissions, origin).then(
      (state) => (state === 'denied' ? dispatch({ type: 'permission_refused' }) : runAgain()),
      () => dispatch({ type: 'permission_refused' }),
    );
  }

  function exportLedger(): void {
    const entries = sessionRef.current?.getLedger().export();
    if (entries) downloadJson(ledgerFilename(new Date()), entries);
  }

  useEffect(() => {
    window.__aegisRunTask = handleStart;
    window.__aegisLedgerExport = () => sessionRef.current?.getLedger().export() ?? [];
    return () => {
      delete window.__aegisRunTask;
      delete window.__aegisLedgerExport;
    };
  }, []);

  function updateSettings(next: SettingsValue): void {
    settingsRef.current = next;
    setSettings(next);
    applyDisplaySettings(next.theme, next.projectorMode);
    void saveSettings(browser.storage.local, next);
  }

  function saveApiKey(provider: ProviderId, apiKey: string, chosenModel?: string): void {
    const base = settingsRef.current;
    const apiKeys = { ...base.apiKeys };
    if (apiKey) apiKeys[provider] = apiKey;
    else delete apiKeys[provider];
    updateSettings({
      ...base,
      provider,
      apiKeys,
      models: chosenModel ? { ...base.models, [provider]: chosenModel } : base.models,
    });
  }

  function testApiKey(provider: ProviderId, apiKey: string) {
    return verifyApiKey(resolveModelConfig({ ...settingsRef.current, provider }, RELEASE, apiKey));
  }

  function changeProvider(provider: ProviderId): void {
    updateSettings({ ...settingsRef.current, provider });
  }

  const keySaved = activeApiKey(settings) !== '';
  const needsKey = RELEASE && !keySaved;
  const providerShort = PROVIDERS[settings.provider].label.replace(/ \(.*\)$/, '');

  if (settingsOpen) {
    return (
      <Settings
        value={settings}
        entityTypes={SETTINGS_ENTITY_TYPES}
        taskRunning={isTaskLive(panelState)}
        release={RELEASE}
        onSaveKey={saveApiKey}
        onTestKey={testApiKey}
        onProviderChange={changeProvider}
        onTestConnection={RELEASE ? undefined : (url, token) => probeGatewayHealth(url, fetch, token)}
        onSave={(next) => {
          const { provider, apiKeys } = settingsRef.current;
          updateSettings({ ...next, provider, apiKeys });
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
      providerBadge={useOwnKey && keySaved ? `BYOK · ${providerShort}` : null}
      backend={perceptionBackend}
      modelsLoadedMB={modelsLoadedMB}
      memory={memory}
      showRawPayload={settings.showRawPayload || settings.projectorMode}
      toastMessage={toastMessage}
      draftTask={draft}
      onDraftChange={changeDraft}
      needsKey={needsKey}
      keyCard={{
        provider: settings.provider,
        savedKey: activeApiKey(settings),
        visible: RELEASE && (!keySaved || keyJustSaved),
        onProviderChange: changeProvider,
        onSave: (key) => {
          saveApiKey(settingsRef.current.provider, key, pickedModel.current);
          setKeyJustSaved(true);
          setTimeout(() => setKeyJustSaved(false), 6000);
        },
        onRemove: () => saveApiKey(settingsRef.current.provider, ''),
        onTest: async (key) => {
          const check = await testApiKey(settingsRef.current.provider, key);
          pickedModel.current = check.ok ? check.model : undefined;
          return check;
        },
      }}
      resumableTask={resumable ? { task: resumable.task, stepsCount: stepsStarted(resumable.log) } : null}
      onResumeTask={() => void handleResume()}
      onDismissResumable={handleDismissSaved}
      grantRequest={
        grantRequest
          ? {
              explanation: grantRequest.explanation,
              onAllowAllSites: () => {
                void browser.permissions.request({ origins: ['<all_urls>'] }).then(
                  (granted) => granted && grantRequest.settle('retry'),
                  () => undefined,
                );
              },
              onStop: handleStop,
            }
          : null
      }
      userWait={userWait}
      errorDetail={errorDetail}
      onStart={(task) => void handleStart(task)}
      onStop={handleStop}
      onOpenSettings={() => setSettingsOpen(true)}
      onSelectTab={(tab) => dispatch({ type: 'tab_selected', tab })}
      onConfirmDecision={handleConfirmDecision}
      onAnswer={questionRequest ? handleAnswer : undefined}
      onViewBlocked={() => dispatch({ type: 'view_blocked' })}
      onRunAgain={runAgain}
      onDismissGuard={() => dispatch({ type: 'guard_dismissed' })}
      onGrantAccess={grantAccess}
      onCancelPermission={() => dispatch({ type: 'permission_cancelled' })}
      onReloadPanel={() => location.reload()}
      onExportLedger={exportLedger}
      onNewTask={() => dispatch({ type: 'new_task' })}
      onSelectStep={(stepId) => dispatch({ type: 'step_selected', stepId })}
      onUnredact={(ref, reason) => {
        if (session?.unredact(ref, reason)) dispatch({ type: 'unredacted', ref });
      }}
    />
  );
}

render(<App />, document.getElementById('root')!);
