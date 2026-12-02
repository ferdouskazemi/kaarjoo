import { describe, expect, it } from 'vitest';
import { keepNearCitedLine, numberLines } from '../profileExtraction.js';

describe('line-referenced AI reading', () => {
  const section = ['Northwind Labs, Remote', 'Frontend Developer', '• Built dashboards', '', 'Contoso Studio, Berlin', 'Web Designer', '• Designed sites'].join('\n');

  it('numbers the non-empty lines for the model', () => {
    const { prompt, lines } = numberLines(section);
    expect(lines).toHaveLength(6);
    expect(prompt.split('\n')[3]).toBe('4| Contoso Studio, Berlin');
  });

  it('drops a value that is not written near the cited line, and keeps the rest', () => {
    const { lines } = numberLines(section);
    const { items, dropped } = keepNearCitedLine(
      [
        { line: 1, title: 'Frontend Developer', company: 'Northwind Labs' },
        // The model put the first job's title on the second job.
        { line: 4, title: 'Frontend Developer', company: 'Contoso Studio' },
        { line: 99, title: 'Web Designer', company: 'Contoso Studio' },
      ],
      lines,
      ['title', 'company']
    );
    expect(items[0]).toEqual({ line: 1, title: 'Frontend Developer', company: 'Northwind Labs' });
    expect(items[1]).toEqual({ line: 4, title: '', company: 'Contoso Studio' });
    expect(items[2].title).toBe('Web Designer'); // no usable line: the whole-text check alone applies
    expect(dropped).toBe(1);
  });
});
