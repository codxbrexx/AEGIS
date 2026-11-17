// UI_DESIGN §6.8 — "Export ledger" saves a local file through a `Blob` URL. Not a network request:
// the bytes never leave the browser except into the user's own downloads folder.

/** `aegis-ledger-2026-11-17T09-30-05Z.json`: sortable, and safe on every filesystem (no colons). */
export function ledgerFilename(now: Date): string {
  return `aegis-ledger-${now.toISOString().replace(/\.\d{3}Z$/, 'Z').replace(/:/g, '-')}.json`;
}

/** Serialises `data` exactly as `JSON.stringify` does (two-space indent) and saves it. */
export function downloadJson(filename: string, data: unknown, doc: Document = document): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = doc.createElement('a');
  link.href = url;
  link.download = filename;
  link.hidden = true;
  doc.body.append(link);
  link.click();
  link.remove();
  // Revoking in the same task can cancel the download in some engines; a short delay does not.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
