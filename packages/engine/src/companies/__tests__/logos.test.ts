import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CompanyLogoService, companyKey, findLogoInPage, greenhouseBoardPage, sniffImage, type PageFetcher } from '../logos.js';

const PNG_64 = (() => {
  const b = Buffer.alloc(120);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'ascii');
  b.writeUInt32BE(64, 16);
  b.writeUInt32BE(64, 20);
  return b;
})();

const ICO_16 = (() => {
  const b = Buffer.alloc(100);
  b.writeUInt16LE(0, 0);
  b.writeUInt16LE(1, 2);
  b.writeUInt16LE(1, 4);
  b[6] = 16;
  return b;
})();

type Route = { status?: number; body: string | Buffer; type?: string; redirect?: string };

function fakeFetcher(routes: Record<string, Route>): PageFetcher & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async fetchLimited(url: string) {
      calls.push(url);
      let current = url;
      for (let i = 0; i < 3 && routes[current]?.redirect; i++) current = routes[current].redirect!;
      const route = routes[current];
      if (!route) return { status: 404, url: current, contentType: 'text/html', body: Buffer.from('not found'), truncated: false };
      return {
        status: route.status ?? 200,
        url: current,
        contentType: route.type ?? (typeof route.body === 'string' ? 'text/html' : 'image/png'),
        body: typeof route.body === 'string' ? Buffer.from(route.body) : route.body,
        truncated: false,
      };
    },
  } as PageFetcher & { calls: string[] };
}

const dirs: string[] = [];
const tempDir = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'kaarjoo-logos-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe('company logos', () => {
  it('uses one key per employer', () => {
    expect(companyKey('Stripe, Inc.')).toBe(companyKey('stripe'));
    expect(companyKey('Acme Ltd')).toBe('acme');
    expect(companyKey('شرکت آریا')).toBe('شرکتآریا');
  });

  it("reads the hiring organization's logo and website from a job page", () => {
    const html = `<html><head><script type="application/ld+json">{"@context":"https://schema.org","@type":"JobPosting","title":"Engineer",
      "hiringOrganization":{"@type":"Organization","name":"Acme","sameAs":"https://acme.example/","logo":{"@type":"ImageObject","url":"https:\\/\\/cdn.example\\/acme.png"}}}</script></head></html>`;
    expect(findLogoInPage(html, 'https://jobs.lever.co/acme/1')).toEqual({
      logo: 'https://cdn.example/acme.png',
      website: 'https://acme.example/',
      icons: [],
    });
  });

  it("reads Ashby's square logo, Greenhouse's uploaded logo and a logo preview image", () => {
    expect(findLogoInPage('{"logoSquareImageUrl":"https://app.ashbyhq.com/api/images/org-theme-logo/a.png","publicWebsite":"https://acme.example/"}', 'https://jobs.ashbyhq.com/acme').logo).toBe(
      'https://app.ashbyhq.com/api/images/org-theme-logo/a.png'
    );
    expect(
      findLogoInPage('<img src="https://s4-recruiting.cdn.greenhouse.io/external_greenhouse_job_boards/logos/400/1/original/x.jpg?17" alt="logo">', 'https://job-boards.greenhouse.io/acme').logo
    ).toBe('https://s4-recruiting.cdn.greenhouse.io/external_greenhouse_job_boards/logos/400/1/original/x.jpg?17');
    expect(findLogoInPage('<meta property="og:image" content="https://img.example/logos/1/logo.gif?w=200&amp;h=200">', 'https://weworkremotely.com/x').logo).toBe(
      'https://img.example/logos/1/logo.gif?w=200&h=200'
    );
    // A social banner is not a logo.
    expect(findLogoInPage('<meta property="og:image" content="https://img.example/social/card.png">', 'https://x.example/').logo).toBeUndefined();
  });

  it('never takes a job board as the employer website and orders site icons big first', () => {
    const html = `<script type="application/ld+json">{"@type":"JobPosting","hiringOrganization":{"name":"Acme","sameAs":"https://remoteok.com/company/acme"}}</script>
      <link rel="icon" href="/favicon-16.png" sizes="16x16"><link rel="apple-touch-icon" href="/apple.png"><link rel="mask-icon" href="/mask.svg">`;
    const found = findLogoInPage(html, 'https://acme.example/careers');
    expect(found.website).toBeUndefined();
    expect(found.icons).toEqual(['https://acme.example/apple.png', 'https://acme.example/favicon-16.png']);
  });

  it('finds the Greenhouse board page from job and embed URLs', () => {
    expect(greenhouseBoardPage('https://job-boards.greenhouse.io/embed/job_app?for=stripe&token=1')).toBe('https://job-boards.greenhouse.io/stripe');
    expect(greenhouseBoardPage('https://boards.greenhouse.io/speechify/jobs/123')).toBe('https://job-boards.greenhouse.io/speechify');
    expect(greenhouseBoardPage('https://jobs.lever.co/acme/1')).toBeUndefined();
  });

  it('recognises images by their bytes, not the server header', () => {
    expect(sniffImage(PNG_64)).toEqual({ mime: 'image/png', width: 64 });
    expect(sniffImage(ICO_16)).toEqual({ mime: 'image/x-icon', width: 16 });
    expect(sniffImage(Buffer.from('<!doctype html><html>not an image</html>'))).toBeNull();
    expect(sniffImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"></svg>'))?.mime).toBe('image/svg+xml');
  });

  it("fetches the job page's logo once and answers later requests from the disk cache", async () => {
    const http = fakeFetcher({
      'https://jobs.ashbyhq.com/acme/1': {
        body: '<script type="application/ld+json">{"@type":"JobPosting","hiringOrganization":{"name":"Acme","logo":"https://img.example/acme.png"}}</script>',
      },
      'https://img.example/acme.png': { body: PNG_64 },
    });
    const dir = tempDir();
    const service = new CompanyLogoService(http, () => dir);
    const [first] = await service.logos([{ company: 'Acme Inc', canonicalUrl: 'https://jobs.ashbyhq.com/acme/1' }]);
    expect(first.dataUrl).toMatch(/^data:image\/png;base64,/);
    expect(first.small).toBeUndefined();

    const again = new CompanyLogoService(fakeFetcher({}), () => dir);
    const [cached] = await again.logos([{ company: 'acme', canonicalUrl: 'https://jobs.ashbyhq.com/acme/2' }]);
    expect(cached.dataUrl).toBe(first.dataUrl);
  });

  it("uses the employer's own site icon when the board page redirects there, and remembers a company without a logo", async () => {
    const http = fakeFetcher({
      'https://job-boards.greenhouse.io/stripe': { body: '', redirect: 'https://stripe.example/jobs' },
      'https://stripe.example/jobs': { body: '<link rel="icon" href="/favicon.ico">' },
      'https://stripe.example/favicon.ico': { body: ICO_16, type: 'image/x-icon' },
    });
    const dir = tempDir();
    const service = new CompanyLogoService(http, () => dir);
    const [stripe, nobody] = await service.logos([
      { company: 'Stripe', canonicalUrl: 'https://job-boards.greenhouse.io/embed/job_app?for=stripe&token=1' },
      { company: 'Nobody Co', canonicalUrl: 'https://remoteok.com/remote-jobs/1' },
    ]);
    expect(stripe.dataUrl).toMatch(/^data:image\/x-icon;base64,/);
    expect(stripe.small).toBe(true);
    expect(nobody).toEqual({ company: 'Nobody Co', dataUrl: null, small: undefined });

    const calls = http.calls.length;
    await service.logos([{ company: 'Nobody Co', canonicalUrl: 'https://remoteok.com/remote-jobs/1' }]);
    expect(http.calls.length).toBe(calls);
  });

  it('prefers the logo the job feed gave', async () => {
    const http = fakeFetcher({ 'https://cdn-images.example/acme': { body: PNG_64 } });
    const dir = tempDir();
    const service = new CompanyLogoService(http, () => dir);
    const [r] = await service.logos([{ company: 'Acme', canonicalUrl: 'https://himalayas.app/companies/acme/jobs/x', logoUrl: 'https://cdn-images.example/acme' }]);
    expect(r.dataUrl).toMatch(/^data:image\/png/);
    expect(http.calls).toEqual(['https://cdn-images.example/acme']);
  });

  it('tries a feed logo that arrives after the company was remembered as having none', async () => {
    const dir = tempDir();
    const first = new CompanyLogoService(fakeFetcher({}), () => dir);
    const [none] = await first.logos([{ company: 'Hivex', canonicalUrl: 'https://himalayas.app/companies/hivex/jobs/x' }]);
    expect(none.dataUrl).toBeNull();
    const http = fakeFetcher({ 'https://cdn-images.example/hivex': { body: PNG_64 } });
    const later = new CompanyLogoService(http, () => dir);
    const [found] = await later.logos([{ company: 'Hivex', canonicalUrl: 'https://himalayas.app/companies/hivex/jobs/x', logoUrl: 'https://cdn-images.example/hivex' }]);
    expect(found.dataUrl).toMatch(/^data:image\/png/);
  });

  it('answers as pending when a lookup takes longer than the batch budget', async () => {
    const slow: PageFetcher = { fetchLimited: () => new Promise(() => {}) };
    const dir = tempDir();
    const service = new CompanyLogoService(slow, () => dir);
    const [r] = await service.logos([{ company: 'Slow Co', canonicalUrl: 'https://slow.example/job' }], 50);
    expect(r).toEqual({ company: 'Slow Co', dataUrl: null, pending: true });
  });
});
