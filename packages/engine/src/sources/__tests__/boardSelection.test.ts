import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CompanyBoard } from '@kaarjoo/shared';
import { BoardYieldStore, boardKeyOf, rankBoardsByYield } from '../boardSelection.js';
import { JobSourcesManager } from '../handler.js';

function board(slug: string, industry = 'Enterprise SaaS & Workflow Automation'): CompanyBoard {
  return {
    id: `board_greenhouse_${slug}`,
    name: slug,
    domain: `${slug}.example.com`,
    atsType: 'greenhouse',
    boardSlug: slug,
    boardUrl: `https://boards.greenhouse.io/${slug}`,
    industry,
    active: true,
    jobCount: 1,
    remotePolicy: 'remote-first',
  } as CompanyBoard;
}

describe('rankBoardsByYield', () => {
  let dir: string;
  let store: BoardYieldStore;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaarjoo-yield-'));
    store = new BoardYieldStore(() => path.join(dir, 'yield.json'));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const pool = Array.from({ length: 40 }, (_, i) => board(`b${i}`));
  const rank = (max = 8) => rankBoardsByYield(pool, { familyKey: 'frontend::global', families: ['frontend'], store, max }).map((b) => b.boardSlug);

  it('gives boards that returned in-family postings up to half the slots', () => {
    store.record('frontend::global', [
      { boardKey: boardKeyOf(pool[30]), total: 6, inFamily: 4 },
      { boardKey: boardKeyOf(pool[35]), total: 3, inFamily: 1 },
      { boardKey: boardKeyOf(pool[0]), total: 5, inFamily: 0 },
    ]);
    const picked = rank();
    expect(picked.slice(0, 2)).toEqual(['b30', 'b35']);
    // Untried boards come next; the board that had no front-end postings goes to the back.
    expect(picked.slice(2)).toEqual(['b1', 'b2', 'b3', 'b4', 'b5', 'b6']);
  });

  it('rotates through untried boards and only then revisits tried ones, oldest first', () => {
    const first = rank();
    store.record('frontend::global', first.map((slug) => ({ boardKey: `greenhouse:${slug}`, total: 0, inFamily: 0 })), 1000);
    const second = rank();
    expect(second.some((s) => first.includes(s))).toBe(false);

    const all = pool.map((b) => ({ boardKey: boardKeyOf(b), total: 0, inFamily: 0 }));
    store.record('frontend::global', all.slice(8), 2000);
    // Every board is now tried and unproductive: the ones tried longest ago come first.
    expect(rank()).toEqual(first);
  });

  it('drops a board from the exploit slots once it stops yielding', () => {
    const key = boardKeyOf(pool[20]);
    store.record('frontend::global', [{ boardKey: key, total: 2, inFamily: 1 }], 1);
    expect(rank()[0]).toBe('b20');
    store.record('frontend::global', [{ boardKey: key, total: 2, inFamily: 0 }], 2);
    expect(rank()).not.toContain('b20');
  });

  it('prefers boards whose industry hints at the family when nothing has been tried yet', () => {
    const mixed = [board('ops', 'Logistics & Supply Chain Tech'), board('studio', 'Design & Creative Software'), board('shop', 'E-Commerce & Digital Marketplace'), board('grid', 'Energy & Climate Technology')];
    const picked = rankBoardsByYield(mixed, { familyKey: 'design::global', families: ['design'], store, max: 2 });
    expect(picked.map((b) => b.boardSlug)).toEqual(['studio', 'shop']);
  });

  it('ranks untried directory boards by their open postings in the family and related families', () => {
    const withRoles = (slug: string, roleFamilies: Record<string, number>) => ({ ...board(slug), roleFamilies });
    const boards = [
      withRoles('sales-heavy', { sales: 120, engineering: 2 }),
      withRoles('frontend-hiring', { frontend: 6, backend: 3 }),
      withRoles('fullstack-only', { fullstack: 8 }),
      withRoles('no-postings-in-family', { finance: 20 }),
    ];
    const picked = rankBoardsByYield(boards, { familyKey: 'frontend::global', families: ['frontend'], store, max: 3 });
    // frontend 6 > fullstack 8 x 0.25 = 2 > engineering 2 x 0.25 = 0.5
    expect(picked.map((b) => b.boardSlug)).toEqual(['frontend-hiring', 'fullstack-only', 'sales-heavy']);
  });

  it('keeps yield per family, so one role does not bias another', () => {
    store.record('backend::global', [{ boardKey: boardKeyOf(pool[39]), total: 8, inFamily: 8 }]);
    expect(rank()).not.toContain('b39');
  });

  it('persists across store instances and survives a corrupt file', () => {
    store.record('frontend::global', [{ boardKey: boardKeyOf(pool[25]), total: 3, inFamily: 3 }]);
    const reopened = new BoardYieldStore(() => path.join(dir, 'yield.json'));
    expect(reopened.get('frontend::global', boardKeyOf(pool[25]))?.score).toBe(1.5);

    fs.writeFileSync(path.join(dir, 'yield.json'), '{not json');
    const fresh = new BoardYieldStore(() => path.join(dir, 'yield.json'));
    expect(fresh.entries('frontend::global')).toEqual({});
  });
});

describe('JobSourcesManager.selectBoardsForQuery', () => {
  it('keeps followed boards and fills the rest from the yield ranking', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaarjoo-yield-'));
    try {
      const store = new BoardYieldStore(() => path.join(dir, 'yield.json'));
      const manager = new JobSourcesManager(store);
      const directory = Array.from({ length: 60 }, (_, i) => board(`d${i}`));
      manager.getCompanyBoards = () => [board('followed'), ...directory];
      manager.addCompanyBoard(board('followed'));
      store.record('frontend::global', [{ boardKey: 'greenhouse:d50', total: 4, inFamily: 3 }]);

      const picked = manager.selectBoardsForQuery({ titles: ['Senior Frontend Engineer'], remoteOnly: true, limit: 50 });
      expect(picked[0].boardSlug).toBe('followed');
      expect(picked[1].boardSlug).toBe('d50');
      expect(picked).toHaveLength(41);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
