/** copy text, also where a page may not use the clipboard directly, such as inside a frame */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const t = document.createElement('textarea');
    t.value = text;
    t.style.cssText = 'position:fixed;opacity:0';
    // next to whatever has the focus, because an open dialog does not let it leave
    (document.activeElement?.closest('[role="dialog"]') ?? document.body).append(t);
    t.select();
    const ok = document.execCommand('copy');
    t.remove();
    return ok;
  }
}
