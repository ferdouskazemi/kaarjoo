import { load } from 'cheerio';
import {
  classifyRoleFamily,
  matchesSearchTitleAndLocation,
  type JobPosting,
  type JobStub,
  type SearchQuery,
} from '@kaarjoo/shared';
import { computeJobHashes } from '../dedup/index.js';
import { htmlToMarkdown } from '../extractors/markdown.js';
import type { AdapterContext, SourceAdapter } from '../types.js';

export class WeWorkRemotelyAdapter implements SourceAdapter {
  public readonly id = 'weworkremotely';
  public readonly name = 'We Work Remotely';
  public readonly homepage = 'https://weworkremotely.com';
  public readonly mode = 'link-only';
  public readonly termsReviewed = {
    date: '2026-01-01',
    notes: 'Public RSS feed provided for job syndication.',
  };
  public readonly rateLimit = {
    requestsPerMinute: 30,
    concurrency: 1,
  };
  public readonly needsBrowser = false;

  private selectFeedsForQuery(query: SearchQuery): string[] {
    const terms = (query.titles && query.titles.length > 0 ? query.titles : query.keywords) || [];
    const families = new Set(terms.map((t) => classifyRoleFamily(t)).filter((f) => f !== 'other'));
    const picked = new Set<string>();
    if (
      families.size === 0 ||
      families.has('engineering') ||
      families.has('frontend') ||
      families.has('backend') ||
      families.has('fullstack') ||
      families.has('mobile') ||
      families.has('qa') ||
      families.has('data')
    ) {
      picked.add('https://weworkremotely.com/categories/remote-programming-jobs.rss');
      picked.add('https://weworkremotely.com/categories/remote-full-stack-programming-jobs.rss');
    }
    if (families.has('devops') || families.has('engineering')) {
      picked.add('https://weworkremotely.com/categories/remote-devops-sysadmin-jobs.rss');
    }
    if (families.has('design')) {
      picked.add('https://weworkremotely.com/categories/remote-design-jobs.rss');
    }
    if (families.has('product')) {
      picked.add('https://weworkremotely.com/categories/remote-product-jobs.rss');
    }
    if (families.has('sales') || families.has('marketing')) {
      picked.add('https://weworkremotely.com/categories/remote-sales-and-marketing-jobs.rss');
    }
    if (families.has('finance') || families.has('operations')) {
      picked.add('https://weworkremotely.com/categories/remote-management-and-finance-jobs.rss');
    }
    if (families.has('hr') || families.has('operations')) {
      picked.add('https://weworkremotely.com/categories/remote-customer-support-jobs.rss');
    }
    if (picked.size === 0) {
      picked.add('https://weworkremotely.com/categories/remote-programming-jobs.rss');
      picked.add('https://weworkremotely.com/categories/remote-management-and-finance-jobs.rss');
    }
    return Array.from(picked);
  }

  public async *search(query: SearchQuery, ctx: AdapterContext): AsyncIterable<JobStub> {
    let count = 0;
    const limit = query.limit ?? 50;
    const feeds = this.selectFeedsForQuery(query);

    for (const feedUrl of feeds) {
      if (count >= limit) break;

      try {
        const res = await ctx.httpClient.fetch(feedUrl, {
          rateLimitPerMinute: this.rateLimit.requestsPerMinute,
          signal: ctx.abortSignal,
        });

        const xml = await res.text();
        const $ = load(xml, { xmlMode: true });

        const items = $('item');

        for (let i = 0; i < items.length; i++) {
          if (count >= limit) break;
          const el = items.eq(i);

          const rawTitle = el.find('title').text().trim();
          const link = el.find('link').text().trim();
          const pubDate = el.find('pubDate').text().trim();
          const description = el.find('description').text().trim();
          const region = el.find('region').text().trim();

          // Title format is usually "CompanyName: Job Title"
          let company = 'Unknown';
          let title = rawTitle;
          if (rawTitle.includes(':')) {
            const parts = rawTitle.split(':');
            company = parts[0].trim();
            title = parts.slice(1).join(':').trim();
          }

          if (!matchesSearchTitleAndLocation(query, title, region || 'Worldwide Remote', 'remote')) {
            continue;
          }

          const stub: JobStub = {
            id: `wwr_${encodeURIComponent(link)}`,
            sourceId: this.id,
            // The RSS item only has the listing link (checked live 2026-11-30). Its Apply button asks
            // job seekers to create an account first, so the review window stops with `login_wall`.
            url: link,
            title,
            company,
            location: region || 'Worldwide Remote',
            remoteType: 'remote',
            postedAt: pubDate ? new Date(pubDate).toISOString() : undefined,
            atsType: 'generic',
            extra: {
              rawDescription: description,
              region,
            },
          };

          count++;
          yield stub;
        }
      } catch (err) {
        ctx.logger?.error(`WeWorkRemotely feed error for ${feedUrl}:`, err);
      }
    }
  }

  public async fetchDetail(stub: JobStub, ctx: AdapterContext): Promise<JobPosting> {
    let rawDescription = stub.extra?.rawDescription as string | undefined;

    if (!rawDescription) {
      const res = await ctx.httpClient.fetch(stub.url, {
        rateLimitPerMinute: this.rateLimit.requestsPerMinute,
        signal: ctx.abortSignal,
      });
      const html = await res.text();
      const $ = load(html);
      rawDescription = $('.listing-container').html() || $('article').html() || '';
    }

    const descriptionMarkdown = htmlToMarkdown(rawDescription || '');

    const hashes = computeJobHashes({
      url: stub.url,
      company: stub.company,
      title: stub.title,
      location: stub.location,
      descriptionMarkdown,
    });

    return {
      id: stub.id,
      sourceId: this.id,
      sourceName: this.name,
      canonicalUrl: hashes.canonicalUrl,
      applyUrl: stub.url,
      title: stub.title,
      company: stub.company,
      location: stub.location,
      remoteType: 'remote',
      employmentType: 'full-time',
      descriptionMarkdown,
      requirements: [],
      postedAt: stub.postedAt,
      atsType: 'generic',
      contentHash: hashes.urlHash,
      simHash: hashes.simHash,
    };
  }
}
