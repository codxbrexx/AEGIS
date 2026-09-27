// @vitest-environment jsdom
// phase_ui_panel.md U.2 — one test per primitive's states (UI_DESIGN §7.13).
import { render } from 'preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button } from '../../src/ui/primitives/Button';
import { IconButton } from '../../src/ui/primitives/IconButton';
import { Card } from '../../src/ui/primitives/Card';
import { Chip } from '../../src/ui/primitives/Chip';
import { SealedChip } from '../../src/ui/primitives/SealedChip';
import { SealedText } from '../../src/ui/primitives/SealedText';
import { Pill } from '../../src/ui/primitives/Pill';
import { StatusDot } from '../../src/ui/primitives/StatusDot';
import { ProgressBar } from '../../src/ui/primitives/ProgressBar';
import { Disclosure } from '../../src/ui/primitives/Disclosure';
import { Tabs } from '../../src/ui/primitives/Tabs';
import { Tooltip } from '../../src/ui/primitives/Tooltip';
import { Field } from '../../src/ui/primitives/Field';
import { LockIcon } from '../../src/ui/icons';

let container: HTMLDivElement;

afterEach(() => {
  if (container) render(null, container);
});

function mount(vnode: preact.ComponentChild): HTMLDivElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  render(vnode, container);
  return container;
}

describe('Button', () => {
  it('renders a real <button>, forwards onClick, and applies the variant class', () => {
    const onClick = vi.fn();
    const el = mount(
      <Button variant="danger" onClick={onClick}>
        Stop
      </Button>,
    );
    const button = el.querySelector('button')!;
    expect(button.textContent).toBe('Stop');
    expect(button.className).toContain('a-btn--danger');
    button.click();
    expect(onClick).toHaveBeenCalled();
  });

  it('forwards disabled and aria-label', () => {
    const el = mount(
      <Button disabled aria-label="Run task">
        Run
      </Button>,
    );
    const button = el.querySelector('button')!;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-label')).toBe('Run task');
  });
});

describe('IconButton', () => {
  it('requires and renders a label as aria-label and title', () => {
    const el = mount(<IconButton icon={<LockIcon />} label="Settings" onClick={() => {}} />);
    const button = el.querySelector('button')!;
    expect(button.getAttribute('aria-label')).toBe('Settings');
    expect(button.getAttribute('title')).toBe('Settings');
    expect(button.querySelector('svg')).not.toBeNull();
  });
});

describe('Card', () => {
  it('applies the tone class and passes through role/aria attributes', () => {
    const el = mount(
      <Card tone="danger" role="alert">
        blocked
      </Card>,
    );
    const div = el.querySelector('div')!;
    expect(div.className).toContain('a-card--danger');
    expect(div.getAttribute('role')).toBe('alert');
  });

  it('defaults to the plain tone with no tone modifier class', () => {
    const el = mount(<Card>plain</Card>);
    const div = el.querySelector('div')!;
    expect(div.className).toBe('a-card');
  });
});

describe('Chip', () => {
  it('renders children with the neutral tone by default', () => {
    const el = mount(<Chip>AADHAAR 1</Chip>);
    expect(el.textContent).toBe('AADHAAR 1');
    expect(el.querySelector('span')!.className).toContain('a-chip--neutral');
  });

  it('applies a sensitivity tone', () => {
    const el = mount(<Chip tone="critical">AADHAAR 1</Chip>);
    expect(el.querySelector('span')!.className).toContain('a-chip--critical');
  });
});

describe('SealedChip', () => {
  it('shows the entity and index, with the sealed tooltip', () => {
    const el = mount(<SealedChip entity="AADHAAR" index="2" />);
    expect(el.textContent).toContain('AADHAAR #2');
    expect(el.querySelector('[title]')!.getAttribute('title')).toMatch(/never saw the real value/);
    expect(el.querySelector('svg')).not.toBeNull();
  });

  it('shows a bare entity with no index for a presence-only placeholder', () => {
    const el = mount(<SealedChip entity="FACE" />);
    expect(el.textContent).toContain('FACE');
    expect(el.textContent).not.toContain('#');
  });
});

describe('SealedText', () => {
  it('renders plain text unchanged when there is no placeholder', () => {
    const el = mount(<SealedText text="Type Aadhaar into field X?" />);
    expect(el.textContent).toBe('Type Aadhaar into field X?');
    expect(el.querySelector('svg')).toBeNull();
  });

  it('renders a chip for an embedded placeholder and keeps the surrounding text', () => {
    const el = mount(<SealedText text={'type ⟪AADHAAR#2⟫ into "Aadhaar number"'} />);
    expect(el.textContent).toContain('AADHAAR #2');
    expect(el.textContent).toContain('into "Aadhaar number"');
    expect(el.querySelector('svg')).not.toBeNull();
  });
});

describe('Pill', () => {
  it('renders children with the given tone', () => {
    const el = mount(<Pill tone="ok">WebGPU</Pill>);
    expect(el.textContent).toBe('WebGPU');
    expect(el.querySelector('span')!.className).toContain('a-pill--ok');
  });
});

describe('StatusDot', () => {
  it('renders the label alongside the dot, never colour alone', () => {
    const el = mount(<StatusDot tone="ok">Server ok</StatusDot>);
    expect(el.textContent).toContain('Server ok');
    expect(el.querySelector('.a-status__dot--ok')).not.toBeNull();
  });

  it('renders with no label for a bare dot', () => {
    const el = mount(<StatusDot tone="muted" />);
    expect(el.querySelector('.a-status__label')).toBeNull();
  });
});

describe('ProgressBar', () => {
  it('clamps value to 0..1 and exposes ARIA progressbar attributes', () => {
    const el = mount(<ProgressBar value={1.5} label="Coverage" />);
    const bar = el.querySelector('[role="progressbar"]')!;
    expect(bar.getAttribute('aria-valuenow')).toBe('100');
    expect(bar.getAttribute('aria-label')).toBe('Coverage');
    const fill = el.querySelector('.a-progress__fill') as HTMLElement;
    expect(fill.style.width).toBe('100%');
  });

  it('renders a negative value as 0%', () => {
    const el = mount(<ProgressBar value={-0.2} />);
    const bar = el.querySelector('[role="progressbar"]')!;
    expect(bar.getAttribute('aria-valuenow')).toBe('0');
  });
});

describe('Disclosure', () => {
  it('hides children until the trigger is clicked, and toggles aria-expanded', async () => {
    const el = mount(<Disclosure summary="Raw JSON">secret bytes</Disclosure>);
    expect(el.textContent).not.toContain('secret bytes');
    const trigger = el.querySelector('button')!;
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    trigger.dispatchEvent(new Event('click', { bubbles: true }));
    await Promise.resolve(); // flush Preact's microtask-scheduled re-render
    expect(el.textContent).toContain('secret bytes');
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
  });

  it('honours defaultOpen', () => {
    const el = mount(
      <Disclosure summary="s" defaultOpen>
        shown
      </Disclosure>,
    );
    expect(el.textContent).toContain('shown');
  });
});

describe('Tabs', () => {
  const items = [
    { id: 'server', label: 'Server saw' },
    { id: 'timeline', label: 'Timeline' },
    { id: 'report', label: 'Report' },
  ];

  it('marks the active tab with aria-selected and a tabIndex of 0', () => {
    const el = mount(<Tabs items={items} activeId="timeline" onChange={() => {}} />);
    const tabs = el.querySelectorAll('[role="tab"]');
    expect(tabs[1]!.getAttribute('aria-selected')).toBe('true');
    expect(tabs[1]!.getAttribute('tabIndex')).toBe('0');
    expect(tabs[0]!.getAttribute('aria-selected')).toBe('false');
    expect(tabs[0]!.getAttribute('tabIndex')).toBe('-1');
  });

  it('calls onChange on click', () => {
    const onChange = vi.fn();
    const el = mount(<Tabs items={items} activeId="server" onChange={onChange} />);
    (el.querySelectorAll('[role="tab"]')[2] as HTMLElement).click();
    expect(onChange).toHaveBeenCalledWith('report');
  });

  it('moves focus with ArrowRight/ArrowLeft, wrapping at the ends', () => {
    const onChange = vi.fn();
    const el = mount(<Tabs items={items} activeId="report" onChange={onChange} />);
    const last = el.querySelectorAll('[role="tab"]')[2] as HTMLElement;
    last.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    expect(onChange).toHaveBeenCalledWith('server');
  });

  it('Home/End jump to the first/last tab', () => {
    const onChange = vi.fn();
    const el = mount(<Tabs items={items} activeId="timeline" onChange={onChange} />);
    const middle = el.querySelectorAll('[role="tab"]')[1] as HTMLElement;
    middle.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
    expect(onChange).toHaveBeenCalledWith('server');
    onChange.mockClear();
    middle.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
    expect(onChange).toHaveBeenCalledWith('report');
  });
});

describe('Tooltip', () => {
  it('sets the native title attribute', () => {
    const el = mount(<Tooltip text="Sealed placeholder">x</Tooltip>);
    expect(el.querySelector('[title="Sealed placeholder"]')).not.toBeNull();
  });
});

describe('Field', () => {
  it('associates the label with the control via htmlFor/id and shows the hint', () => {
    const el = mount(
      <Field label="Server URL" htmlFor="server-url" hint="HTTPS only">
        <input id="server-url" />
      </Field>,
    );
    const label = el.querySelector('label')!;
    expect(label.getAttribute('for')).toBe('server-url');
    expect(label.textContent).toBe('Server URL');
    expect(el.textContent).toContain('HTTPS only');
  });
});
