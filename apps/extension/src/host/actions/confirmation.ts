// phase_ui_panel.md U7 (U.22) / UI_DESIGN §7.6 — what the confirmation card may know about an action
// awaiting the user's decision. Built in the host, where the vault is, so masking happens in one
// place and the panel only ever receives the masked form.
//
//  - `targetName` is the SANITIZED name the server saw (`context.nodes[].name`), never the raw page
//    string: a field label can itself contain personal data.
//  - `values[].masked` comes from `Vault.preview`, which never returns the value.
//  - A `type` action's literal `text` from the server is not carried (model output; it may echo page
//    data and the card does not need it).

import type { OverlayVerb } from '../../shared/messages';
import type { RiskReason } from './risk';

export type ConfirmationReason = RiskReason | 'rehydrate_confirm';

export interface ConfirmationValue {
  ref: string;
  entity: string;
  sensitivity: string;
  masked: string;
}

export interface ConfirmationRequest {
  op: 'click' | 'type' | 'select' | 'scroll' | 'click_point';
  targetName?: string;
  reasons: ConfirmationReason[];
  values: ConfirmationValue[];
  /** The host asked the page to outline the target (UI_DESIGN §8.1). */
  outlined: boolean;
}

export function overlayVerbOf(op: ConfirmationRequest['op']): OverlayVerb {
  return op === 'click_point' ? 'click' : op;
}
