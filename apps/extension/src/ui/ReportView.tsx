// phase_2_spine.md §7 (T-2.29, FR-5) — a `report` action's content, rendered as-is. Placeholder
// resolution (design.md §13.2's "Done" state: "placeholders resolved locally") is Phase 3's job —
// Phase 2 has no placeholders to resolve, so this renders exactly what the model sent.
//
// phase_ui_panel.md U1: classes instead of inline styles. Local placeholder resolution display
// and the Copy button are U10.
export interface ReportViewProps {
  title?: string;
  content: string;
}

export function ReportView({ title, content }: ReportViewProps) {
  return (
    <section class="a-report">
      {title && <h4 class="a-report__title">{title}</h4>}
      <p class="a-report__body">{content}</p>
    </section>
  );
}
