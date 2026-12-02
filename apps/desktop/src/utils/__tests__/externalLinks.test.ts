// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installExternalLinkHandler } from '../externalLinks.js';

describe('installExternalLinkHandler', () => {
  let uninstall: (() => void) | undefined;
  afterEach(() => {
    uninstall?.();
    document.body.innerHTML = '';
  });

  const link = (href: string, target?: string) => {
    const a = document.createElement('a');
    a.href = href;
    if (target) a.target = target;
    a.innerHTML = '<span>Apply yourself</span>';
    document.body.appendChild(a);
    return a;
  };
  const click = (el: Element) => {
    const ev = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    el.dispatchEvent(ev);
    return ev;
  };

  it('opens "Apply yourself" and other new-window links in the system browser', () => {
    // Regression for 2026-12-01: on manual-only jobs, "Apply yourself" did nothing in the app.
    const open = vi.fn(async () => ({ status: 'ok' }));
    uninstall = installExternalLinkHandler(document, open);
    const a = link('https://jobs.example.com/apply/123?ref=a&b=c', '_blank');
    const ev = click(a.querySelector('span')!); // a click on the icon or text inside the link
    expect(open).toHaveBeenCalledWith('https://jobs.example.com/apply/123?ref=a&b=c');
    expect(ev.defaultPrevented).toBe(true);
  });

  it('opens the link even though the shell plugin also listens for these clicks', () => {
    // Regression for 2026-12-02: the Tauri shell plugin's own <body> handler cancelled every
    // target="_blank" click and called a command the app may not use, so "View posting" did nothing.
    const pluginHandler = vi.fn((e: MouseEvent) => {
      if ((e.target as Element).closest('a[target="_blank"]')) e.preventDefault();
    });
    document.body.addEventListener('click', pluginHandler);
    const open = vi.fn(async () => ({ status: 'ok' }));
    uninstall = installExternalLinkHandler(document, open);
    const ev = click(link('https://boards.greenhouse.io/acme/jobs/123', '_blank').querySelector('span')!);
    document.body.removeEventListener('click', pluginHandler);
    expect(open).toHaveBeenCalledWith('https://boards.greenhouse.io/acme/jobs/123');
    expect(pluginHandler).not.toHaveBeenCalled();
    expect(ev.defaultPrevented).toBe(true);
  });

  it('leaves in-app links and non-web links alone', () => {
    const open = vi.fn(async () => ({ status: 'ok' }));
    uninstall = installExternalLinkHandler(document, open);
    click(link(`${window.location.origin}/jobs`));
    click(link('mailto:someone@example.com', '_blank'));
    expect(open).not.toHaveBeenCalled();
  });

  it('reports a failure to open instead of hiding it', async () => {
    const onError = vi.fn();
    uninstall = installExternalLinkHandler(document, async () => Promise.reject(new Error('no browser')), onError);
    click(link('https://example.com/job', '_blank'));
    await new Promise((r) => setTimeout(r, 0));
    expect(onError).toHaveBeenCalledWith('https://example.com/job', expect.any(Error));
  });
});
