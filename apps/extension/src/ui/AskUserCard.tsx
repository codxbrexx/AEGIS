// UI_DESIGN §7.10 / phase_ui_panel.md U.29 — displays `ask_user` questions from the model.
// Model text is untrusted data (C-4): always rendered as text, never HTML.
// Because `Session` has no mid-step reply channel today, the reply field lets the user append
// their answer and re-run cleanly rather than dropping the question or losing their prompt.

import { useState } from 'preact/hooks';
import { WarningIcon } from './icons';
import { Button } from './primitives/Button';
import { Card } from './primitives/Card';

export interface AskUserCardProps {
  question: string;
  onAnswer?: (answer: string | null) => void;
  onReplyWithTask?: (answer: string) => void;
}

export function AskUserCard({ question, onAnswer, onReplyWithTask }: AskUserCardProps) {
  const [answer, setAnswer] = useState('');

  function submit(): void {
    const trimmed = answer.trim();
    if (!trimmed) return;
    if (onAnswer) {
      onAnswer(trimmed);
      setAnswer('');
      return;
    }
    onReplyWithTask?.(trimmed);
  }

  return (
    <Card tone="warn" role="alertdialog" aria-label="AEGIS needs an answer" class="a-ask">
      <p class="a-card__title a-card__title--icon">
        <WarningIcon />
        AEGIS needs an answer
      </p>
      <p class="a-card__body">{question}</p>
      {onAnswer || onReplyWithTask ? (
        <div class="a-ask__reply">
          <input
            type="text"
            class="a-input"
            value={answer}
            placeholder="Type your answer…"
            aria-label="Answer"
            onInput={(e) => setAnswer((e.target as HTMLInputElement).value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                submit();
              }
            }}
          />
          <Button variant="primary" disabled={answer.trim().length === 0} onClick={submit}>
            {onAnswer ? 'Answer' : 'Answer & run'}
          </Button>
          {onAnswer && (
            <Button variant="secondary" onClick={() => onAnswer(null)}>
              Cancel
            </Button>
          )}
        </div>
      ) : (
        <p class="a-text-xs a-text-muted">Answer by editing the task and running again.</p>
      )}
    </Card>
  );
}

