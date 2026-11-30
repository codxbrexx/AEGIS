// UI_DESIGN §6.3 (U8, U.26) — per-model loading progress card.
// Sizes come from models.manifest.json bytes, never hand-typed approximations.

import { formatMB } from './format';
import { CheckIcon, CrossIcon, LockIcon } from './icons';
import { Card } from './primitives/Card';
import { ProgressBar } from './primitives/ProgressBar';
import type { ModelLoadItem } from './store';

export interface LoadingCardProps {
  models: readonly ModelLoadItem[];
}

const STATE_TEXT: Record<ModelLoadItem['state'], string> = {
  queued: 'Queued',
  verifying: 'Verifying…',
  loading: 'Loading…',
  loaded: 'Loaded',
  lazy: '(lazy)',
  failed: 'Failed',
};

export function LoadingCard({ models }: LoadingCardProps) {
  const resident = models.filter((m) => m.resident);
  const loadedCount = resident.filter((m) => m.state === 'loaded').length;
  const totalCount = resident.length;
  const fraction = totalCount > 0 ? loadedCount / totalCount : 0;

  return (
    <Card role="status" class="a-loading">
      <div class="a-loading__head">
        <span class="a-card__title">Loading on-device models</span>
        {totalCount > 0 && (
          <span class="a-text-sm a-text-muted">
            {loadedCount} / {totalCount}
          </span>
        )}
      </div>

      {totalCount > 0 && <ProgressBar value={fraction} tone="accent" label="Model loading progress" />}

      {models.length > 0 && (
        <ul class="a-loading__list">
          {models.map((m) => (
            <li key={m.id} class={`a-loading__row a-loading__row--${m.state}`}>
              <span class="a-loading__icon" aria-hidden="true">
                {m.state === 'loaded' ? <CheckIcon size={14} /> : m.state === 'failed' ? <CrossIcon size={14} /> : m.state === 'verifying' || m.state === 'loading' ? '◌' : '·'}
              </span>
              <span class="a-loading__name">{m.label}</span>
              <span class="a-loading__size">{formatMB(m.bytes / (1024 * 1024))}</span>
              <span class="a-loading__state">{STATE_TEXT[m.state]}</span>
            </li>
          ))}
        </ul>
      )}

      <p class="a-loading__note a-text-xs a-text-muted">
        <LockIcon size={12} /> SHA-256 checksums verified before use.
      </p>
    </Card>
  );
}

