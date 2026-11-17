// phase_2_spine.md §7 (T-2.26) — natural-language task entry, start/stop (FR-3: stop must be
// effective mid-step, not just between steps — enforced by src/host/session.ts's `cancel()`
// calling straight into the controller, which aborts an in-flight server request immediately
// (T-2.18), not by anything queued here).
//
// phase_ui_panel.md U1: classes and the Button primitive instead of inline styles; behaviour
// (single-line input, trimmed task text, disabled while running) is unchanged. The textarea with
// Enter/Shift+Enter and the "Stopping…" label are U2.

import { useEffect, useRef, useState } from 'preact/hooks';
import { Button } from './primitives/Button';

export interface TaskInputProps {
  running: boolean;
  disabled?: boolean;
  onStart: (task: string) => void;
  onStop: () => void;
}

export function TaskInput({ running, disabled, onStart, onStop }: TaskInputProps) {
  const [task, setTask] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  // UI_DESIGN §6.1: the task input has focus when the panel opens, and again after "New task"
  // (the parent remounts this component with a new key).
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  return (
    <div class="a-taskbar">
      <input
        ref={inputRef}
        type="text"
        value={task}
        disabled={running || disabled}
        placeholder="e.g. log in and submit the form"
        onInput={(e) => setTask((e.target as HTMLInputElement).value)}
        class="a-input"
        aria-label="Task"
      />
      {running ? (
        <Button variant="danger" onClick={onStop} aria-label="Stop task">
          Stop
        </Button>
      ) : (
        <Button variant="primary" onClick={() => task.trim() && onStart(task.trim())} disabled={disabled || task.trim().length === 0} aria-label="Run task">
          Run
        </Button>
      )}
    </div>
  );
}
