// UI_DESIGN §7.10 — the report text, placeholders resolved locally by ReportView's own caller
// rules. U3 only places it under the tab; copy / export / resolved-value tooltips are later.

import { ReportView } from '../ReportView';

export interface ReportTabProps {
  report: { title?: string; content: string } | null;
}

export function ReportTab({ report }: ReportTabProps) {
  if (!report) return <p class="a-empty">No report yet.</p>;
  return <ReportView title={report.title} content={report.content} />;
}
