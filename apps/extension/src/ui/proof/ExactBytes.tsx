// UI_DESIGN.md §7.9e — the evidence: exactly the bytes that were sent, collapsed by default with
// their size. The text is `JSON.stringify(payload, null, 2)` and nothing else: no tinting of
// placeholders, no chips, no redaction of the redaction (UI_DESIGN §4.5: "it must be the exact
// bytes"). That is what makes it comparable to the ledger and checkable by a judge.

import { useMemo, useState } from 'preact/hooks';
import type { SanitizedContext } from '@aegis/protocol';
import { copyText } from '../clipboard';
import { formatBytes } from '../format';
import { CheckIcon } from '../icons';
import { Button } from '../primitives/Button';
import { Disclosure } from '../primitives/Disclosure';

export function ExactBytes({ payload }: { payload: SanitizedContext }) {
  const json = useMemo(() => JSON.stringify(payload, null, 2), [payload]);
  const size = useMemo(() => new TextEncoder().encode(json).length, [json]);
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle');

  const onCopy = async () => setCopy((await copyText(json)) ? 'copied' : 'failed');

  return (
    <Disclosure
      summary={
        <>
          Exact bytes sent <span class="a-text-muted">({formatBytes(size)})</span>
        </>
      }
    >
      <div class="a-bytes">
        <div class="a-bytes__bar">
          <Button variant="secondary" onClick={onCopy}>
            Copy
          </Button>
          <span class="a-bytes__state" role="status">
            {copy === 'copied' && (
              <>
                <CheckIcon size={12} /> Copied
              </>
            )}
            {copy === 'failed' && "Couldn't copy"}
          </span>
        </div>
        <pre class="a-bytes__json" tabIndex={0} aria-label="Exact bytes sent to the server">
          {json}
        </pre>
      </div>
    </Disclosure>
  );
}
