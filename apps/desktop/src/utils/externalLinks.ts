/**
 * Links meant to open outside the app (job postings, "Apply yourself" on manual-only jobs,
 * company pages) use target="_blank". Inside the app's own window such a click does nothing,
 * so every one is caught here and opened in the user's default browser instead.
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
    open(href).catch((err) => onError(href, err));
  };
  root.addEventListener('click', onClick);
  return () => root.removeEventListener('click', onClick);
}
