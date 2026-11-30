// UI_DESIGN §9 / phase_ui_panel.md U9 — Settings view.
// Grouped into Connection, On-device models, Privacy, and Display with sticky header & footer,
// saved/unsaved pill, integrated token show/hide, Test connection, sensitivity-grouped entity
// search with override counter + reset, Theme, Projector mode, live-task hint, and discard guard.

import { useEffect, useState } from 'preact/hooks';
import { defaultPolicy } from '@aegis/policy';
import type { EntityType } from '@aegis/recognizers';
import type { GatewayHealth } from '../host/egress/gateway-client';
import type { KeyCheck } from '../host/egress/model-client';
import { PROVIDERS, PROVIDER_IDS, type ProviderId } from '../host/egress/providers';
import { cleanApiKey, looksLikeApiKey, type AlwaysRedactMap, type BackendPref, type NerProfile, type Settings as SettingsValue, type ThemePref } from '../host/settings/store';
import { SENSITIVITY_ORDER, type SensitivityClass } from './format';
import { ChevronIcon, ChipIcon, EyeIcon, EyeOffIcon, LockIcon, SearchIcon, ServerIcon, ShieldIcon, SunIcon } from './icons';
import { Button } from './primitives/Button';
import { IconButton } from './primitives/IconButton';
import { StatusDot, type StatusTone } from './primitives/StatusDot';
import { applyDisplaySettings } from './theme';

export interface SettingsProps {
  value: SettingsValue;
  entityTypes: readonly EntityType[];
  taskRunning?: boolean;
  release?: boolean;
  onSaveKey?: (provider: ProviderId, key: string, model?: string) => void;
  onTestKey?: (provider: ProviderId, key: string) => Promise<KeyCheck>;
  onProviderChange?: (provider: ProviderId) => void;
  onTestConnection?: (serverUrl: string, accessToken: string) => Promise<GatewayHealth>;
  onSave(next: SettingsValue): void;
  onClose(): void;
}

const HEALTH_TEST_VIEW: Record<GatewayHealth, { tone: StatusTone; text: string }> = {
  ok: { tone: 'ok', text: 'Server ok' },
  replay: { tone: 'warn', text: 'Replay mode' },
  unreachable: { tone: 'danger', text: 'Server unreachable' },
};

function isValidUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

function areSettingsEqual(a: SettingsValue, b: SettingsValue): boolean {
  if (
    a.provider !== b.provider ||
    (a.models[a.provider] ?? '') !== (b.models[b.provider] ?? '') ||
    a.modelUrl !== b.modelUrl ||
    a.modelName !== b.modelName ||
    a.serverUrl !== b.serverUrl ||
    a.accessToken !== b.accessToken ||
    a.backend !== b.backend ||
    a.nerProfile !== b.nerProfile ||
    a.policyId !== b.policyId ||
    a.debugOverlay !== b.debugOverlay ||
    a.showRawPayload !== b.showRawPayload ||
    a.theme !== b.theme ||
    a.projectorMode !== b.projectorMode
  ) {
    return false;
  }
  const keysA = Object.keys(a.alwaysRedact).filter((k) => a.alwaysRedact[k as EntityType]);
  const keysB = Object.keys(b.alwaysRedact).filter((k) => b.alwaysRedact[k as EntityType]);
  if (keysA.length !== keysB.length) return false;
  return keysA.every((k) => b.alwaysRedact[k as EntityType] === true);
}

type KeyStatus = { kind: 'idle' } | { kind: 'testing' } | { kind: 'ok'; note?: string } | { kind: 'warn'; text: string } | { kind: 'bad'; text: string };

function maskedKey(key: string): string {
  return key.length > 8 ? `${key.slice(0, 4)}…${key.slice(-4)}` : '••••';
}

export function Settings({ value, entityTypes, taskRunning = false, release = false, onSaveKey, onTestKey, onProviderChange, onTestConnection, onSave, onClose }: SettingsProps) {
  const [draft, setDraft] = useState<SettingsValue>(value);
  const [showToken, setShowToken] = useState(false);
  const [keyDraft, setKeyDraft] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [keyStatus, setKeyStatus] = useState<KeyStatus>({ kind: 'idle' });
  const [urlError, setUrlError] = useState<string | null>(null);
  const [testState, setTestState] = useState<'idle' | 'testing' | GatewayHealth>('idle');
  const [entityQuery, setEntityQuery] = useState('');
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const preset = PROVIDERS[draft.provider];
  const providerName = preset.label.replace(/ \(.*\)$/, '');
  const savedApiKey = draft.apiKeys[draft.provider] ?? '';

  const dirty = !areSettingsEqual(draft, value);
  const overrideCount = Object.values(draft.alwaysRedact).filter(Boolean).length;

  // Live-preview theme and projector mode immediately as the user toggles them in Settings.
  useEffect(() => {
    applyDisplaySettings(draft.theme, draft.projectorMode);
  }, [draft.theme, draft.projectorMode]);

  function cancelAndClose(): void {
    applyDisplaySettings(value.theme, value.projectorMode);
    onClose();
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleBack();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  function set<K extends keyof SettingsValue>(key: K, v: SettingsValue[K]): void {
    setConfirmDiscard(false);
    setDraft((prev) => ({ ...prev, [key]: v }));
  }

  function setAlwaysRedact(entity: EntityType, always: boolean): void {
    setConfirmDiscard(false);
    const next: AlwaysRedactMap = { ...draft.alwaysRedact };
    if (always) next[entity] = true;
    else delete next[entity];
    set('alwaysRedact', next);
  }

  function resetOverrides(): void {
    setConfirmDiscard(false);
    set('alwaysRedact', {});
  }

  function handleBack(): void {
    if (dirty && !confirmDiscard) {
      setConfirmDiscard(true);
      return;
    }
    cancelAndClose();
  }

  async function runConnectionTest(): Promise<void> {
    if (!onTestConnection) return;
    if (!isValidUrl(draft.serverUrl)) {
      setUrlError('Enter a valid http:// or https:// URL.');
      return;
    }
    setUrlError(null);
    setTestState('testing');
    const result = await onTestConnection(draft.serverUrl.trim(), draft.accessToken);
    setTestState(result);
  }

  function handleSave(): void {
    if (!release && draft.serverUrl.trim() && !isValidUrl(draft.serverUrl)) {
      setUrlError('Enter a valid http:// or https:// URL.');
      return;
    }
    if (!release && !draft.serverUrl.trim()) {
      setUrlError('Enter a valid http:// or https:// URL.');
      return;
    }
    onSave({ ...draft, serverUrl: draft.serverUrl.trim() });
  }

  async function saveProviderKey(): Promise<void> {
    const cleaned = cleanApiKey(keyDraft);
    if (!looksLikeApiKey(cleaned)) {
      setKeyStatus({ kind: 'bad', text: `That does not look like an API key. Copy the whole key from ${providerName}.` });
      return;
    }
    let pickedModel: string | undefined;
    if (onTestKey) {
      setKeyStatus({ kind: 'testing' });
      const check = await onTestKey(draft.provider, cleaned);
      if (!check.ok && check.reason === 'invalid_key') {
        setKeyStatus({ kind: 'bad', text: `${providerName} rejected this key. Check that you copied all of it.` });
        return;
      }
      pickedModel = check.ok ? check.model : undefined;
      setKeyDraft('');
      setShowApiKey(false);
      if (!check.ok) setKeyStatus({ kind: 'warn', text: `Key saved, but ${providerName} could not be reached right now.` });
      else if (!check.visionModelListed) setKeyStatus({ kind: 'warn', text: `Key saved, but none of AEGIS's vision models is available on this account.` });
      else setKeyStatus({ kind: 'ok', note: check.model ? `Model: ${preset.models.find((m) => m.id === check.model)?.label ?? check.model}` : undefined });
    } else {
      setKeyDraft('');
      setShowApiKey(false);
      setKeyStatus({ kind: 'ok' });
    }
    setDraft((prev) => ({
      ...prev,
      apiKeys: { ...prev.apiKeys, [prev.provider]: cleaned },
      models: pickedModel ? { ...prev.models, [prev.provider]: pickedModel } : prev.models,
    }));
    onSaveKey?.(draft.provider, cleaned, pickedModel);
  }

  function removeProviderKey(): void {
    setDraft((prev) => {
      const apiKeys = { ...prev.apiKeys };
      delete apiKeys[prev.provider];
      return { ...prev, apiKeys };
    });
    setKeyStatus({ kind: 'idle' });
    onSaveKey?.(draft.provider, '');
  }

  const query = entityQuery.trim().toLowerCase();
  const filteredEntities = query ? entityTypes.filter((e) => e.toLowerCase().includes(query)) : entityTypes;

  const groupedEntities = new Map<SensitivityClass, EntityType[]>();
  for (const cls of SENSITIVITY_ORDER) groupedEntities.set(cls, []);
  for (const entity of filteredEntities) {
    const cls = (defaultPolicy.entityClass[entity] ?? 'LOW') as SensitivityClass;
    groupedEntities.get(cls)?.push(entity);
  }

  return (
    <div class="a-panel a-settings">
      <header class="a-header">
        <IconButton icon={<ChevronIcon pointing="left" />} label="Back to panel" onClick={handleBack} />
        <h3 class="a-settings__header-title">Settings</h3>
        <span class={`a-pill a-settings__status-pill ${dirty ? 'a-pill--warn' : 'a-pill--ok'}`}>
          <StatusDot tone={dirty ? 'warn' : 'ok'}>{dirty ? 'Unsaved changes' : 'Saved'}</StatusDot>
        </span>
      </header>

      <div class="a-panel__body a-settings__body a-scroll">
        {confirmDiscard && (
          <div class="a-card a-card--warn" role="alert">
            <p class="a-card__body">Discard unsaved changes?</p>
            <div class="a-card__actions">
              <Button variant="danger" onClick={cancelAndClose}>
                Discard
              </Button>
              <Button variant="secondary" onClick={() => setConfirmDiscard(false)}>
                Keep editing
              </Button>
            </div>
          </div>
        )}

        {taskRunning && (
          <p class="a-settings__notice a-text-sm">
            A task is running. Backend, NER profile, and policy changes apply from the next task.
          </p>
        )}

        <section class="a-settings__group">
          <div class="a-settings__group-head">
            <h4 class="a-settings__group-title">
              <ShieldIcon size={14} />
              <span>Model &amp; API key</span>
            </h4>
            <span class={`a-pill ${savedApiKey ? 'a-pill--ok' : 'a-pill--muted'}`}>
              <StatusDot tone={savedApiKey ? 'ok' : 'muted'}>{savedApiKey ? `Saved (${maskedKey(savedApiKey)})` : 'No key saved'}</StatusDot>
            </span>
          </div>

          <div class="a-field a-field--stack">
            <label class="a-field__label" for="settings-provider">
              Provider
            </label>
            <select
              id="settings-provider"
              value={draft.provider}
              class="a-select"
              onChange={(e) => {
                const nextProvider = (e.target as HTMLSelectElement).value as ProviderId;
                set('provider', nextProvider);
                setKeyDraft('');
                setKeyStatus({ kind: 'idle' });
                onProviderChange?.(nextProvider);
              }}
            >
              {PROVIDER_IDS.map((id) => (
                <option key={id} value={id}>
                  {PROVIDERS[id].label}
                </option>
              ))}
            </select>
            <span class="a-field__hint">
              Your key stays in extension storage and goes only to {providerName}.{' '}
              <a href={preset.keysUrl} target="_blank" rel="noreferrer">
                Get a free {providerName} key
              </a>
            </span>
          </div>

          <div class="a-field a-field--stack">
            <label class="a-field__label" for="settings-api-key">
              {providerName} API key
            </label>
            <div class="a-field__inline">
              <div class="a-token-wrap" style={{ flex: 1, minWidth: 0 }}>
                <input
                  id="settings-api-key"
                  type={showApiKey ? 'text' : 'password'}
                  value={keyDraft}
                  placeholder={savedApiKey ? `Saved ${maskedKey(savedApiKey)} — paste new key to replace` : `Paste your ${providerName} API key`}
                  onInput={(e) => {
                    setKeyDraft((e.target as HTMLInputElement).value);
                    setKeyStatus({ kind: 'idle' });
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && keyDraft.trim()) {
                      e.preventDefault();
                      void saveProviderKey();
                    }
                  }}
                  class="a-input a-input--mono a-token-wrap__input"
                />
                <IconButton
                  class="a-token-wrap__toggle"
                  icon={showApiKey ? <EyeOffIcon size={15} /> : <EyeIcon size={15} />}
                  label={showApiKey ? 'Hide API key' : 'Show API key'}
                  aria-pressed={showApiKey}
                  onClick={() => setShowApiKey((v) => !v)}
                />
              </div>
              <Button variant="secondary" disabled={!keyDraft.trim() || keyStatus.kind === 'testing'} onClick={() => void saveProviderKey()}>
                {keyStatus.kind === 'testing' ? 'Testing…' : 'Save key'}
              </Button>
              {savedApiKey && (
                <Button variant="ghost" onClick={removeProviderKey}>
                  Remove
                </Button>
              )}
            </div>
            {keyStatus.kind === 'bad' && <span class="a-field__hint a-text-danger">{keyStatus.text}</span>}
            {keyStatus.kind === 'warn' && <span class="a-field__hint">{keyStatus.text}</span>}
            {keyStatus.kind === 'ok' && <span class="a-field__hint">Key verified and saved.{keyStatus.note ? ` ${keyStatus.note}` : ''}</span>}
          </div>

          <div class="a-field a-field--stack">
            <label class="a-field__label" for="settings-model">
              Model
            </label>
            <select
              id="settings-model"
              value={draft.models[draft.provider] ?? preset.models[0]!.id}
              onChange={(e) => set('models', { ...draft.models, [draft.provider]: (e.target as HTMLSelectElement).value })}
              class="a-select"
            >
              {preset.models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
        </section>

        {!release && (
          <section class="a-settings__group">
            <div class="a-settings__group-head">
              <h4 class="a-settings__group-title">
                <ServerIcon size={14} />
                <span>Connection</span>
              </h4>
              {testState !== 'idle' && testState !== 'testing' && HEALTH_TEST_VIEW[testState] && (
                <span class={`a-pill a-pill--${HEALTH_TEST_VIEW[testState]!.tone}`}>
                  <StatusDot tone={HEALTH_TEST_VIEW[testState]!.tone}>{HEALTH_TEST_VIEW[testState]!.text}</StatusDot>
                </span>
              )}
            </div>

            <div class="a-field a-field--stack">
              <label class="a-field__label" for="settings-server-url">
                Server URL
              </label>
              <div class="a-field__inline">
                <input
                  id="settings-server-url"
                  type="url"
                  value={draft.serverUrl}
                  onInput={(e) => {
                    setUrlError(null);
                    setTestState('idle');
                    set('serverUrl', (e.target as HTMLInputElement).value);
                  }}
                  onBlur={() => {
                    if (!isValidUrl(draft.serverUrl)) setUrlError('Enter a valid http:// or https:// URL.');
                  }}
                  class="a-input a-input--mono"
                />
                {onTestConnection && (
                  <Button variant="secondary" onClick={runConnectionTest} disabled={testState === 'testing'}>
                    {testState === 'testing' ? 'Testing…' : 'Test'}
                  </Button>
                )}
              </div>
              {urlError && <span class="a-field__hint a-text-danger">{urlError}</span>}
            </div>

            <div class="a-field a-field--stack">
              <label class="a-field__label" for="settings-access-token">
                Access token
              </label>
              <div class="a-token-wrap">
                <input
                  id="settings-access-token"
                  type={showToken ? 'text' : 'password'}
                  value={draft.accessToken}
                  onInput={(e) => set('accessToken', (e.target as HTMLInputElement).value)}
                  class="a-input a-input--mono a-token-wrap__input"
                />
                <IconButton
                  class="a-token-wrap__toggle"
                  icon={showToken ? <EyeOffIcon size={15} /> : <EyeIcon size={15} />}
                  label={showToken ? 'Hide token' : 'Show token'}
                  aria-pressed={showToken}
                  onClick={() => setShowToken((v) => !v)}
                />
              </div>
            </div>

            <div class="a-field a-field--stack">
              <label class="a-field__label" for="settings-model-url">
                Custom model URL (dev override)
              </label>
              <input
                id="settings-model-url"
                type="text"
                value={draft.modelUrl}
                placeholder="Empty = use selected provider"
                onInput={(e) => set('modelUrl', (e.target as HTMLInputElement).value)}
                class="a-input a-input--mono"
              />
            </div>

            <div class="a-field a-field--stack">
              <label class="a-field__label" for="settings-model-name">
                Custom model name (dev override)
              </label>
              <input
                id="settings-model-name"
                type="text"
                value={draft.modelName}
                placeholder="Empty = use selected model"
                onInput={(e) => set('modelName', (e.target as HTMLInputElement).value)}
                class="a-input a-input--mono"
              />
            </div>
          </section>
        )}

        <section class="a-settings__group">
          <h4 class="a-settings__group-title">
            <ChipIcon size={14} />
            <span>On-device models</span>
          </h4>

          <div class="a-field a-field--stack">
            <label class="a-field__label">Backend</label>
            <div class="a-segmented" role="group" aria-label="Backend">
              {(['auto', 'webgpu', 'wasm'] as const satisfies readonly BackendPref[]).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  class={`a-segmented__btn${draft.backend === opt ? ' a-segmented__btn--active' : ''}`}
                  aria-pressed={draft.backend === opt}
                  onClick={() => set('backend', opt)}
                >
                  {opt === 'auto' ? 'Auto' : opt === 'webgpu' ? 'WebGPU' : 'WASM'}
                </button>
              ))}
            </div>
            <span class="a-field__hint">Auto uses WebGPU when available.</span>
          </div>

          {!release && (
            <div class="a-field a-field--stack">
              <label class="a-field__label">NER profile</label>
              <div class="a-segmented" role="group" aria-label="NER profile">
                {(['S', 'L'] as const satisfies readonly NerProfile[]).map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    class={`a-segmented__btn${draft.nerProfile === opt ? ' a-segmented__btn--active' : ''}`}
                    aria-pressed={draft.nerProfile === opt}
                    onClick={() => set('nerProfile', opt)}
                  >
                    {opt === 'S' ? 'S · Fast' : 'L · Full NER'}
                  </button>
                ))}
              </div>
              <span class="a-field__hint">S: pattern recognisers only · L: adds on-device privacy-filter (~945 MB, WebGPU).</span>
            </div>
          )}
        </section>

        <section class="a-settings__group">
          <div class="a-settings__group-head">
            <h4 class="a-settings__group-title">
              <LockIcon size={14} />
              <span>Privacy</span>
            </h4>
            <span class="a-text-xs a-text-muted a-mono">
              {overrideCount} {overrideCount === 1 ? 'override' : 'overrides'}
            </span>
          </div>

          <div class="a-field">
            <label class="a-field__label" for="settings-policy">
              Policy
            </label>
            <select id="settings-policy" value={draft.policyId} onChange={(e) => set('policyId', (e.target as HTMLSelectElement).value)} class="a-select">
              <option value="default">default</option>
            </select>
          </div>

          <div class="a-settings__subhead">
            <span class="a-settings__section-title">Per-type redaction policy</span>
            {overrideCount > 0 && (
              <button type="button" class="a-link-btn" onClick={resetOverrides}>
                Reset
              </button>
            )}
          </div>
          <div class="a-search">
            <SearchIcon size={14} />
            <input
              type="search"
              class="a-input a-search__input"
              value={entityQuery}
              placeholder="Filter entity types…"
              aria-label="Filter entity types"
              onInput={(e) => setEntityQuery((e.target as HTMLInputElement).value)}
            />
          </div>
          <div class="a-entity-list a-scroll">
            {SENSITIVITY_ORDER.map((cls) => {
              const items = groupedEntities.get(cls) ?? [];
              if (items.length === 0) return null;
              return (
                <div key={cls} class="a-entity-group">
                  <div class="a-entity-group__bar">
                    <span class={`a-entity-group__head a-summary__class--${cls.toLowerCase()}`}>{cls}</span>
                    <span class="a-text-xs a-text-muted a-mono">{items.length}</span>
                  </div>
                  {items.map((entity) => (
                    <div key={entity} class="a-entity-row">
                      <input
                        id={`settings-always-redact-${entity}`}
                        type="checkbox"
                        checked={draft.alwaysRedact[entity] === true}
                        onChange={(e) => setAlwaysRedact(entity, (e.target as HTMLInputElement).checked)}
                      />
                      <label for={`settings-always-redact-${entity}`} class="a-entity-row__label a-mono">
                        {entity}
                      </label>
                      <span class={`a-entity-row__state${draft.alwaysRedact[entity] ? ' a-entity-row__state--forced' : ''}`}>
                        {draft.alwaysRedact[entity] ? 'always redact' : 'follow policy'}
                      </span>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </section>

        <section class="a-settings__group">
          <h4 class="a-settings__group-title">
            <SunIcon size={14} />
            <span>Display</span>
          </h4>

          <div class="a-field a-field--stack">
            <span class="a-field__label">Theme</span>
            <div class="a-segmented" role="group" aria-label="Theme">
              {(['system', 'light', 'dark'] as const satisfies readonly ThemePref[]).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  class={`a-segmented__btn${draft.theme === opt ? ' a-segmented__btn--active' : ''}`}
                  aria-pressed={draft.theme === opt}
                  onClick={() => set('theme', opt)}
                >
                  {opt[0]!.toUpperCase() + opt.slice(1)}
                </button>
              ))}
            </div>
          </div>

          <div class="a-divider" />

          <div class="a-field a-field--toggle">
            <div>
              <label class="a-field__label" for="settings-projector-mode">
                Projector mode
              </label>
              <div class="a-field__hint">Scales text 1.25× and raises contrast for demos.</div>
            </div>
            <input
              id="settings-projector-mode"
              type="checkbox"
              role="switch"
              class="a-switch"
              checked={draft.projectorMode}
              onChange={(e) => set('projectorMode', (e.target as HTMLInputElement).checked)}
            />
          </div>

          <div class="a-divider" />

          <div class="a-field a-field--toggle">
            <label class="a-field__label" for="settings-show-raw-payload">
              Show raw payload
            </label>
            <input
              id="settings-show-raw-payload"
              type="checkbox"
              role="switch"
              class="a-switch"
              checked={draft.showRawPayload}
              onChange={(e) => set('showRawPayload', (e.target as HTMLInputElement).checked)}
            />
          </div>

          <div class="a-divider" />

          <div class="a-field a-field--toggle">
            <div>
              <label class="a-field__label" for="settings-debug-overlay">
                Debug overlay
              </label>
              <div class="a-field__hint">Draws redaction boxes on the page. Hidden during capture.</div>
            </div>
            <input
              id="settings-debug-overlay"
              type="checkbox"
              role="switch"
              class="a-switch"
              checked={draft.debugOverlay}
              onChange={(e) => set('debugOverlay', (e.target as HTMLInputElement).checked)}
            />
          </div>
        </section>
      </div>

      <footer class="a-settings__footer">
        <div class="a-settings__actions">
          <Button variant="primary" onClick={handleSave}>
            Save
          </Button>
          <Button variant="secondary" onClick={handleBack}>
            Close
          </Button>
        </div>
      </footer>
    </div>
  );
}
