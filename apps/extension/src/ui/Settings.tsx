// design.md §13.5 (FR-35, T-6.11) — every row in that table, one control each, no more and no
// less. `entityTypes` is passed in (from `defaultPolicy`'s own `entityClass` keys) rather than a
// second hardcoded entity-type list living here — the base policy is already this project's one
// real source for "every entity type that exists."
//
// phase_ui_panel.md U1: classes instead of the ROW_STYLE/LABEL_STYLE inline-style constants (the
// same `.a-field`/`.a-field__label` classes Field.tsx wraps, so the row layout is identical).
// Grouping into sections, segmented controls, Test connection, Theme and Projector mode are U9.

import { useState } from 'preact/hooks';
import type { EntityType } from '@aegis/recognizers';
import type { AlwaysRedactMap, BackendPref, NerProfile, Settings as SettingsValue } from '../host/settings/store';
import { Button } from './primitives/Button';

export interface SettingsProps {
  value: SettingsValue;
  entityTypes: readonly EntityType[];
  onSave(next: SettingsValue): void;
  onClose(): void;
}

export function Settings({ value, entityTypes, onSave, onClose }: SettingsProps) {
  const [draft, setDraft] = useState<SettingsValue>(value);

  function set<K extends keyof SettingsValue>(key: K, v: SettingsValue[K]): void {
    setDraft((prev) => ({ ...prev, [key]: v }));
  }

  function setAlwaysRedact(entity: EntityType, always: boolean): void {
    const next: AlwaysRedactMap = { ...draft.alwaysRedact };
    if (always) next[entity] = true;
    else delete next[entity];
    set('alwaysRedact', next);
  }

  return (
    <div class="a-panel a-panel__body">
      <h3 class="a-title">Settings</h3>

      <div class="a-field">
        <label class="a-field__label" for="settings-server-url">
          Server URL
        </label>
        <input
          id="settings-server-url"
          type="text"
          value={draft.serverUrl}
          onInput={(e) => set('serverUrl', (e.target as HTMLInputElement).value)}
          class="a-input"
        />
      </div>

      <div class="a-field">
        <label class="a-field__label" for="settings-access-token">
          Access token
        </label>
        <input
          id="settings-access-token"
          type="password"
          value={draft.accessToken}
          onInput={(e) => set('accessToken', (e.target as HTMLInputElement).value)}
          class="a-input"
        />
      </div>

      <div class="a-field">
        <label class="a-field__label" for="settings-backend">
          Backend
        </label>
        <select id="settings-backend" value={draft.backend} onChange={(e) => set('backend', (e.target as HTMLSelectElement).value as BackendPref)} class="a-select">
          <option value="auto">auto</option>
          <option value="webgpu">WebGPU</option>
          <option value="wasm">WASM</option>
        </select>
      </div>

      <div class="a-field">
        <label class="a-field__label" for="settings-ner-profile">
          NER profile
        </label>
        <select
          id="settings-ner-profile"
          value={draft.nerProfile}
          onChange={(e) => set('nerProfile', (e.target as HTMLSelectElement).value as NerProfile)}
          class="a-select"
        >
          <option value="S">S</option>
          <option value="L">L</option>
        </select>
      </div>

      <div class="a-field">
        <label class="a-field__label" for="settings-policy">
          Policy
        </label>
        <select id="settings-policy" value={draft.policyId} onChange={(e) => set('policyId', (e.target as HTMLSelectElement).value)} class="a-select">
          <option value="default">default</option>
        </select>
      </div>

      <div class="a-field">
        <label class="a-field__label" for="settings-debug-overlay">
          Debug overlay
        </label>
        <input
          id="settings-debug-overlay"
          type="checkbox"
          checked={draft.debugOverlay}
          onChange={(e) => set('debugOverlay', (e.target as HTMLInputElement).checked)}
        />
      </div>

      <div class="a-field">
        <label class="a-field__label" for="settings-show-raw-payload">
          Show raw payload
        </label>
        <input
          id="settings-show-raw-payload"
          type="checkbox"
          checked={draft.showRawPayload}
          onChange={(e) => set('showRawPayload', (e.target as HTMLInputElement).checked)}
        />
      </div>

      <div class="a-settings__section-title">Per-type redaction policy</div>
      <div class="a-entity-list">
        {entityTypes.map((entity) => (
          <div key={entity} class="a-entity-row">
            <input
              id={`settings-always-redact-${entity}`}
              type="checkbox"
              checked={draft.alwaysRedact[entity] === true}
              onChange={(e) => setAlwaysRedact(entity, (e.target as HTMLInputElement).checked)}
            />
            <label for={`settings-always-redact-${entity}`} class="a-entity-row__label">
              {entity}
            </label>
            <span class="a-entity-row__state">{draft.alwaysRedact[entity] ? 'always redact' : 'follow policy'}</span>
          </div>
        ))}
      </div>

      <div class="a-settings__actions">
        <Button variant="primary" onClick={() => onSave(draft)}>
          Save
        </Button>
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      </div>
    </div>
  );
}
