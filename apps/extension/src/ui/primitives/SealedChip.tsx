// UI_DESIGN.md §4.5 — "the single most recognisable element in AEGIS." Renders one
// `⟪ENTITY#n⟫` (or a bare `⟪ENTITY⟫` with no index) as a lock icon plus mono text, with the
// tooltip UI_DESIGN §4.5 specifies. See `SealedText.tsx` for tokenizing a whole string into these.

import { LockIcon } from '../icons';

export interface SealedChipProps {
  entity: string;
  index?: string | null;
}

const TOOLTIP = 'Sealed placeholder. The server never saw the real value.';

export function SealedChip({ entity, index }: SealedChipProps) {
  return (
    <span class="a-chip a-chip--sealed" title={TOOLTIP}>
      <LockIcon />
      <span class="a-chip__label">
        {entity}
        {index ? ` #${index}` : ''}
      </span>
    </span>
  );
}
