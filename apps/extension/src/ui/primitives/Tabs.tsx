// UI_DESIGN.md §7.5/§10.1 — the ARIA tabs pattern for "Server saw / Timeline / Report" (built for
// real starting phase_ui_panel.md's U3; this component exists from U1 so its keyboard behaviour has
// its own test independent of that later wiring). Arrow keys move between tabs, Home/End jump to
// the ends, matching the WAI-ARIA Tabs pattern the spec calls for.

export interface TabItem {
  id: string;
  label: string;
  /** UI_DESIGN §7.5 — a dot for "new content arrived while another tab was open". */
  badge?: boolean;
}

export interface TabsProps {
  items: TabItem[];
  activeId: string;
  onChange: (id: string) => void;
}

export function Tabs({ items, activeId, onChange }: TabsProps) {
  function onKeyDown(event: KeyboardEvent, index: number): void {
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      const direction = event.key === 'ArrowRight' ? 1 : -1;
      const next = items[(index + direction + items.length) % items.length];
      if (next) onChange(next.id);
    } else if (event.key === 'Home') {
      event.preventDefault();
      const first = items[0];
      if (first) onChange(first.id);
    } else if (event.key === 'End') {
      event.preventDefault();
      const last = items[items.length - 1];
      if (last) onChange(last.id);
    }
  }

  return (
    <div class="a-tabs" role="tablist">
      {items.map((item, i) => (
        <button
          key={item.id}
          type="button"
          role="tab"
          id={`tab-${item.id}`}
          aria-selected={item.id === activeId}
          aria-controls={`tabpanel-${item.id}`}
          tabIndex={item.id === activeId ? 0 : -1}
          class={`a-tabs__tab${item.id === activeId ? ' a-tabs__tab--active' : ''}`}
          onClick={() => onChange(item.id)}
          onKeyDown={(event) => onKeyDown(event, i)}
        >
          {item.label}
          {item.badge && <span class="a-tabs__dot" role="img" aria-label="new" />}
        </button>
      ))}
    </div>
  );
}
