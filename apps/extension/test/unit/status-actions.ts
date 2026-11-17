// Test helper: a StatusActions object whose every callback does nothing, for tests that only care
// about what renders. Override the one you are checking.
import type { StatusActions } from '../../src/ui/StatusZone';

export function noopStatusActions(over: Partial<StatusActions> = {}): StatusActions {
  const noop = () => {};
  return {
    onConfirmDecision: noop,
    onViewBlocked: noop,
    onRunAgain: noop,
    onDismissGuard: noop,
    onGrantAccess: noop,
    onCancelPermission: noop,
    onOpenSettings: noop,
    onReloadPanel: noop,
    onExportLedger: noop,
    onNewTask: noop,
    ...over,
  };
}
