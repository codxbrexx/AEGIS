// phase_ui_panel.md §5.2 — what the step card is allowed to know about a plan: the verb, the
// placeholder refs it uses, and the target's name *as the server saw it*. Deliberately narrow:
//
//  - `targetName` is looked up in a map of SANITIZED node names (`context.nodes[].name`, the exact
//    strings that were sent), never read from the live DOM, so the panel shows what the server saw
//    and never a raw page string;
//  - a `type` action's literal `text` is NOT carried (it is model output that may echo page data,
//    and the card has no need to show it); only a vault `ref` is, and a ref is a placeholder, not a
//    value;
//  - nothing here touches the vault, so no real value can enter a SessionEvent through this path.

import type { ActionPlan } from '@aegis/protocol';

export interface PlannedActionView {
  op: string;
  /** Sanitized accessible name of the target node, when the action has one and it was sent. */
  targetName?: string;
  /** Placeholder refs the action uses, e.g. `['⟪AADHAAR#2⟫']`. */
  refs: string[];
}

export function plannedActionViews(plan: ActionPlan, sanitizedNameOf: (nodeId: string) => string | undefined): PlannedActionView[] {
  return plan.actions.map((action) => {
    const view: PlannedActionView = { op: action.op, refs: [] };
    if ('node' in action && typeof action.node === 'string') {
      const name = sanitizedNameOf(action.node);
      if (name) view.targetName = name;
    }
    if (action.op === 'type' && 'ref' in action && typeof action.ref === 'string') view.refs.push(action.ref);
    return view;
  });
}
