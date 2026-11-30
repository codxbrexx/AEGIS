// UI_DESIGN §7.2 — natural-language task entry, start/stop (FR-3: stop must be effective
// mid-step, not just between steps). Enter submits when idle; Stop shows "Stopping…" until
// the session finishes cancelling.

import { useEffect, useRef, useState } from 'preact/hooks';
import { PlayIcon, StopIcon } from './icons';
import { Button } from './primitives/Button';

export interface TaskInputProps {
  running: boolean;
  disabled?: boolean;
  initialValue?: string;
  value?: string;
  onValueChange?: (text: string) => void;
  onStart: (task: string) => void;
  onStop: () => void;
}

export function TaskInput({ running, disabled, initialValue = '', value, onValueChange, onStart, onStop }: TaskInputProps) {
  const [internalTask, setInternalTask] = useState(initialValue);
  const task = value ?? internalTask;
  const [stopping, setStopping] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  function updateTask(next: string): void {
    if (value === undefined) setInternalTask(next);
    onValueChange?.(next);
  }

  // Sync when the caller injects a pre-filled prompt (quick-start chips or AskUser reply).
  useEffect(() => {
    if (initialValue) {
      setInternalTask(initialValue);
      onValueChange?.(initialValue);
    }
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
      <div class="a-composer">
        <input
          ref={inputRef}
          type="text"
          value={task}
          disabled={running || disabled}
          placeholder="e.g. log in and submit the form"
          onInput={(e) => updateTask((e.target as HTMLInputElement).value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              runTask();
            }
          }}
          class="a-input a-composer__input"
          aria-label="Task"
        />
        {running ? (
          <Button variant="danger" disabled={stopping} onClick={stopTask} aria-label="Stop task">
            <StopIcon size={11} /><span>{stopping ? 'Stopping…' : 'Stop'}</span>
          </Button>
        ) : (
          <Button variant="primary" onClick={runTask} disabled={disabled || task.trim().length === 0} aria-label="Run task">
            <PlayIcon size={11} /><span>Run</span>
          </Button>
        )}
      </div>
    </div>
  );
}
