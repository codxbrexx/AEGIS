// UI_DESIGN §7.10 — the report view plus local Export ledger action.

import { DownloadIcon } from '../icons';
import { Button } from '../primitives/Button';
import { ReportView } from '../ReportView';

export interface ReportTabProps {
  report: { title?: string; content: string } | null;
  onExportLedger?: () => void;
}

export function ReportTab({ report, onExportLedger }: ReportTabProps) {
  if (!report) return <p class="a-empty">No report yet.</p>;
  return (
    <div class="a-report-tab">
      <ReportView title={report.title} content={report.content} />
      {onExportLedger && (
        <div class="a-report-tab__actions">
          <Button variant="secondary" onClick={onExportLedger}>
            <DownloadIcon size={14} />
            <span>Export ledger</span>
          </Button>
        </div>
      )}
    </div>
  );
}
