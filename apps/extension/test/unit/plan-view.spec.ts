// phase_ui_panel.md §5.2 — what the step card may know about a plan.
import { describe, expect, it } from 'vitest';
import type { ActionPlan } from '@aegis/protocol';
import { plannedActionViews } from '../../src/host/actions/plan-view';

const names = new Map([
  ['n-1', 'Sign in'],
  ['n-2', 'Aadhaar number'],
]);
const nameOf = (id: string) => names.get(id);
const plan = (actions: unknown[]) => ({ step_id: 's-1', actions }) as unknown as ActionPlan;

describe('plannedActionViews', () => {
  it('a click carries its sanitized target name and no refs', () => {
    expect(plannedActionViews(plan([{ op: 'click', node: 'n-1' }]), nameOf)).toEqual([{ op: 'click', targetName: 'Sign in', refs: [] }]);
  });

  it('a type-with-ref carries the placeholder ref and the target name', () => {
    expect(plannedActionViews(plan([{ op: 'type', node: 'n-2', ref: '⟪AADHAAR#2⟫' }]), nameOf)).toEqual([{ op: 'type', targetName: 'Aadhaar number', refs: ['⟪AADHAAR#2⟫'] }]);
  });

  it('PRIVACY: a literal type text is never carried', () => {
    const [view] = plannedActionViews(plan([{ op: 'type', node: 'n-2', text: 'hunter2-literal' }]), nameOf);
    expect(JSON.stringify(view)).not.toContain('hunter2-literal');
    expect(view).toEqual({ op: 'type', targetName: 'Aadhaar number', refs: [] });
  });

  it('PRIVACY: report content, done summary and ask_user text are never carried', () => {
    const views = plannedActionViews(plan([{ op: 'report', content: 'Ramesh Kumar, 234567890124' }, { op: 'ask_user', question: 'Is it 234567890124?' }, { op: 'done', summary: 'Aadhaar 234567890124' }]), nameOf);
    expect(JSON.stringify(views)).not.toContain('234567890124');
    expect(views.map((v) => v.op)).toEqual(['report', 'ask_user', 'done']);
  });

  it('a target the server was never sent has no name, rather than a guess', () => {
    expect(plannedActionViews(plan([{ op: 'click', node: 'n-999' }]), nameOf)).toEqual([{ op: 'click', refs: [] }]);
  });

  it('actions with no node keep just their verb', () => {
    expect(plannedActionViews(plan([{ op: 'wait', ms: 500 }, { op: 'click_point', x: 1, y: 2, label: 'Pay now' }]), nameOf)).toEqual([
      { op: 'wait', refs: [] },
      { op: 'click_point', refs: [] },
    ]);
  });

  it('keeps plan order', () => {
    const views = plannedActionViews(plan([{ op: 'click', node: 'n-2' }, { op: 'click', node: 'n-1' }]), nameOf);
    expect(views.map((v) => v.targetName)).toEqual(['Aadhaar number', 'Sign in']);
  });
});
