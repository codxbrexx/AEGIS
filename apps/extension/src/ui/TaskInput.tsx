// UI_DESIGN §7.2 — natural-language task entry, start/stop (FR-3: stop must be effective
// mid-step, not just between steps). Enter submits when idle; Stop shows "Stopping…" until
// the session finishes cancelling.

import { useEffect, useRef, useState } from 'preact/hooks';
import { Button } from './primitives/Button';

export interface TaskInputProps {
  running: boolean;
  disabled?: boolean;
  initialValue?: string;
  onStart: (task: string) => void;
  onStop: () => void;
}

export function TaskInput({ running, disabled, initialValue = '', onStart, onStop }: TaskInputProps) {
  const [task, setTask] = useState(initialValue);
  const [stopping, setStopping] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Sync when the caller injects a pre-filled prompt (quick-start chips or AskUser reply).
  useEffect(() => {
    if (initialValue) setTask(initialValue);
  }, [initialValue]);

  // Reset stopping state as soon as the task stops running.
  useEffect(() => {
    if (!running) setStopping(false);
  }, [running]);

  // UI_DESIGN §6.1: the task input has focus when the panel opens, and again after "New task"
  // (the parent remounts this component with a new key).
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  function runTask(): void {
    const trimmed = task.trim();
    if (!trimmed || running || disabled) return;
    onStart(trimmed);
  }

  function stopTask(): void {
    setStopping(true);
    onStop();
  }

  return (
    <div class="a-taskbar">
      <input
        ref={inputRef}
        type="text"
        value={task}
        disabled={running || disabled}
        placeholder="e.g. log in and submit the form"
        onInput={(e) => setTask((e.target as HTMLInputElement).value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            runTask();
          }
        }}
        class="a-input"
        aria-label="Task"
      />
      {running ? (
        <Button variant="danger" disabled={stopping} onClick={stopTask} aria-label="Stop task">
          {stopping ? 'Stopping…' : 'Stop'}
        </Button>
      ) : (
        <Button variant="primary" onClick={runTask} disabled={disabled || task.trim().length === 0} aria-label="Run task">
          Run
        </Button>
      )}
    </div>
  );
}
