// Bring your own key: the one thing a user must do before AEGIS can run a task. Shown on the main
// panel until a key is saved, and again in Settings. The key is checked against the API before it is
// stored (a rejected key is never saved); an unreachable API only warns, so a user who is offline
// can still store the key they typed.

import { useState } from 'preact/hooks';
import { cleanApiKey, looksLikeApiKey } from '../host/settings/store';
import type { KeyCheck } from '../host/egress/model-client';
import { PROVIDERS, PROVIDER_IDS, type ProviderId } from '../host/egress/providers';
import { Button } from './primitives/Button';
import { Card } from './primitives/Card';

export interface ApiKeyCardProps {
  /** Which model API the key is for. */
  provider: ProviderId;
  onProviderChange(provider: ProviderId): void;
  /** The saved key for `provider`, or '' when none. */
  savedKey: string;
  onSave(key: string): void;
  onRemove(): void;
  /** Asks the API whether the key works (host/egress/model-client.ts `verifyApiKey`). */
  onTest(key: string): Promise<KeyCheck>;
  /** The card's own heading is left out where a parent already has one (Settings). */
  heading?: boolean;
}

type Status = { kind: 'idle' } | { kind: 'testing' } | { kind: 'ok'; note?: string } | { kind: 'warn'; text: string } | { kind: 'bad'; text: string };

function maskedKey(key: string): string {
  return key.length > 8 ? `${key.slice(0, 4)}…${key.slice(-4)}` : '••••';
}

export function ApiKeyCard({ provider, onProviderChange, savedKey, onSave, onRemove, onTest, heading = true }: ApiKeyCardProps) {
  const preset = PROVIDERS[provider];
  const name = preset.label.replace(/ \(.*\)$/, '');
  const [draft, setDraft] = useState('');
  const [reveal, setReveal] = useState(false);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });

  async function save(): Promise<void> {
    const key = cleanApiKey(draft);
    if (!looksLikeApiKey(key)) {
      setStatus({ kind: 'bad', text: `That does not look like an API key. Copy the whole key from the ${name} console.` });
      return;
    }
    setStatus({ kind: 'testing' });
    const check = await onTest(key);
    if (!check.ok && check.reason === 'invalid_key') {
      setStatus({ kind: 'bad', text: `${name} rejected this key. Check that you copied all of it, or create a new one.` });
      return;
    }
    onSave(key);
    setDraft('');
    setReveal(false);
    if (!check.ok) setStatus({ kind: 'warn', text: `Key saved, but ${name} could not be reached to check it. It will be tried on your next task.` });
    else if (!check.visionModelListed) setStatus({ kind: 'warn', text: `Key saved, but none of the vision models AEGIS uses is available to it. Tasks may fail until your ${name} account has access.` });
    else setStatus({ kind: 'ok', note: check.model ? `Model: ${preset.models.find((m) => m.id === check.model)?.label ?? check.model}` : undefined });
  }

  return (
    <Card tone={savedKey ? 'default' : 'warn'} data-testid="api-key-card" class="a-stack">
      {heading && <p class="a-card__title">{savedKey ? `Your ${name} API key` : 'Add a free API key to start'}</p>}
      <div class="a-field a-field--stack">
        <label htmlFor="api-provider" class="a-field__label">
          Model provider
        </label>
        <select
          id="api-provider"
          value={provider}
          class="a-select"
          onChange={(e) => {
            setDraft('');
            setStatus({ kind: 'idle' });
            onProviderChange((e.target as HTMLSelectElement).value as ProviderId);
          }}
        >
          {PROVIDER_IDS.map((id) => (
            <option key={id} value={id}>
              {PROVIDERS[id].label}
            </option>
          ))}
        </select>
      </div>
      <p class="a-card__body a-text-xs a-text-muted">
        AEGIS plans each step with a vision model on {name}, using <strong>your own</strong> free key. The key stays in this browser and is sent only to{' '}
        {new URL(preset.origin).host}. Only redacted pages ever leave your device. {preset.freeTier}.
        {preset.freeTierMayTrain ? ' On the free tier the provider may use requests (already redacted) to improve its models.' : ''}{' '}
        <a href={preset.keysUrl} target="_blank" rel="noreferrer">
          Get a free key
        </a>
      </p>

      {savedKey && (
        <div class="a-field__inline">
          <span class="a-pill a-pill--ok">Key saved</span>
          <code class="a-mono a-text-xs">{maskedKey(savedKey)}</code>
          <Button variant="secondary" onClick={onRemove}>
            Remove
          </Button>
        </div>
      )}

      <div class="a-field__inline">
        <input
          id="api-key-input"
          type={reveal ? 'text' : 'password'}
          value={draft}
          placeholder={savedKey ? 'Paste a new key to replace it' : preset.keyPlaceholder}
          aria-label={`${name} API key`}
          autoComplete="off"
          spellcheck={false}
          onInput={(e) => {
            setDraft((e.target as HTMLInputElement).value);
            if (status.kind !== 'testing') setStatus({ kind: 'idle' });
          }}
          onKeyDown={(e) => e.key === 'Enter' && draft.trim() && void save()}
          class="a-input a-input--mono"
          style={{ flex: 1, minWidth: 0 }}
        />
        <Button variant="secondary" onClick={() => setReveal(!reveal)} aria-label={reveal ? 'Hide key' : 'Show key'}>
          {reveal ? 'Hide' : 'Show'}
        </Button>
        <Button variant="primary" onClick={() => void save()} disabled={!draft.trim() || status.kind === 'testing'}>
          {status.kind === 'testing' ? 'Checking…' : 'Save key'}
        </Button>
      </div>

      {(status.kind === 'ok' || status.kind === 'bad' || status.kind === 'warn') && (
        <div role="status" class={`a-text-xs${status.kind === 'bad' ? ' a-text-danger' : ''}`}>
          {status.kind === 'ok' ? `Key works. You can run a task now.${status.note ? ` ${status.note}.` : ''}` : status.text}
        </div>
      )}
    </Card>
  );
}
