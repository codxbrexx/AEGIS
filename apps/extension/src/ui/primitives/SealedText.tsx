// UI_DESIGN.md §4.5 — renders any string that may contain `⟪ENTITY#n⟫` syntax, replacing each
// match with a `SealedChip` and leaving everything else (including escaped `‹‹…››` text) as plain
// text. Used wherever step-derived text reaches the panel: a confirmation description, a planned
// action line, a report. The parsing itself lives in `format.ts`'s `tokenizePlaceholders`, kept
// separate so it has a plain unit test with no jsdom dependency.

import { Fragment } from 'preact';
import { tokenizePlaceholders } from '../format';
import { SealedChip } from './SealedChip';

export interface SealedTextProps {
  text: string;
}

export function SealedText({ text }: SealedTextProps) {
  const tokens = tokenizePlaceholders(text);
  return (
    <>
      {tokens.map((token, i) =>
        token.kind === 'chip' ? (
          // Index as key: `tokens` is a static, non-reordering parse of one string per render.
          <SealedChip key={i} entity={token.entity} index={token.index} />
        ) : (
          <Fragment key={i}>{token.value}</Fragment>
        ),
      )}
    </>
  );
}
