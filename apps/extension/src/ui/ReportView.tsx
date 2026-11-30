// UI_DESIGN §7.10 (FR-5, U10) — renders `report` content as text (never HTML, C-4) with any
// sealed placeholders rendered as chips, plus a local Copy button.

import { useEffect, useState } from 'preact/hooks';
import { copyText } from './clipboard';
import { CheckIcon, CopyIcon } from './icons';
import { Button } from './primitives/Button';
import { SealedText } from './primitives/SealedText';

export interface ReportViewProps {
  title?: string;
  content: string;
}

export function ReportView({ title, content }: ReportViewProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(id);
  }, [copied]);

  async function handleCopy(): Promise<void> {
    if (await copyText(content)) setCopied(true);
  }

  return (
    <section class="a-report">
      <div class="a-report__head">
        {title ? <h4 class="a-report__title">{title}</h4> : <span class="a-text-sm a-text-muted">Task report</span>}
        <Button variant="ghost" class="a-report__copy" onClick={handleCopy} aria-label="Copy report">
          {copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </Button>
      </div>
      <p class="a-report__body">
        <SealedText text={content} />
      </p>
    </section>
  );
}
