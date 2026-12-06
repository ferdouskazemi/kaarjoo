import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { COPY, DEFAULT_INSTALLER_LANG } from '../i18n';

describe('installer language', () => {
  it('opens in English, left to right, with Persian still available', () => {
    expect(DEFAULT_INSTALLER_LANG).toBe('en');
    expect(COPY.fa).toBeDefined();
    const html = fs.readFileSync(path.resolve(__dirname, '../../index.html'), 'utf8');
    expect(html).toMatch(/<html lang="en" dir="ltr"/);
    const app = fs.readFileSync(path.resolve(__dirname, '../App.tsx'), 'utf8');
    expect(app).toContain('useState<Lang>(DEFAULT_INSTALLER_LANG)');
  });
});
