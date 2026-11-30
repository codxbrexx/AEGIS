// "Copy" for the exact-bytes view. The async Clipboard API needs a secure context and a user
// gesture; `execCommand('copy')` on a hidden textarea is the fallback some extension contexts
// still need. Never throws: the caller shows "Couldn't copy" instead of failing silently.

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // fall through to the legacy path
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}
