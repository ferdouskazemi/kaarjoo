/**
 * Links meant to open outside the app (job postings, "Apply yourself" on manual-only jobs,
 * company pages) use target="_blank". Inside the app's own window such a click does nothing,
 * so every one is caught here and opened in the user's default browser instead.
 *
 * The click is taken in the capture phase, before anything else sees it: the Tauri shell
 * plugin injects its own handler on <body> that cancels every target="_blank" click and calls
 * its "open" command, which this app is not permitted to use. That handler ran first, the
 * command was refused without a word, and this handler skipped the already-cancelled click:
 * "View posting" did nothing at all (owner, 2026-12-02, twice).
 */
export function installExternalLinkHandler(
  root: Document,
  open: (url: string) => Promise<unknown>,
  onError: (url: string, err: unknown) => void = (url, err) => console.error(`[links] Could not open ${url}:`, err)
): () => void {
  const onClick = (event: MouseEvent) => {
    if (event.defaultPrevented || event.button !== 0) return;
    const target = event.target as Element | null;
    const anchor = target?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!anchor) return;
    const href = anchor.href;
    if (!/^https?:\/\//i.test(href)) return;
    // In-app navigation (same origin, no new window) is left alone.
    const external = anchor.target === '_blank' || new URL(href).origin !== root.location.origin;
    if (!external) return;
    event.preventDefault();
    // No other handler may act on this click (the shell plugin's would cancel it and fail).
    event.stopPropagation();
    open(href).catch((err) => onError(href, err));
  };
  root.addEventListener('click', onClick, true);
  return () => root.removeEventListener('click', onClick, true);
}
