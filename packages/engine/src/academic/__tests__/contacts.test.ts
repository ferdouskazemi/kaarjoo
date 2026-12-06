import { describe, expect, it } from 'vitest';
import { deobfuscateEmail, isPersonName, readDepartmentPage } from '../contacts.js';

// A made-up department page in the shapes colleges use (cards, a table, plain lines).
const page = `<!doctype html><html><head><title>Biology Department | Example Valley College</title>
<meta property="og:site_name" content="Example Valley College"></head><body>
<header><nav><a href="/">Home</a> <a href="mailto:webmaster@example.edu">Webmaster</a></nav></header>
<h1>Department of Biology</h1>
<p>Questions? Contact the Biology Department Office at <a href="mailto:biology@example.edu">biology@example.edu</a>.</p>
<div class="views-row"><div class="person-card"><h3>Dr. Jane Q. Rivera</h3><p>Professor and Department Chair</p><a href="mailto:jrivera@example.edu">jrivera@example.edu</a></div></div>
<div class="views-row"><div class="person-card"><h3><a href="mailto:mchen@example.edu">Michael Chen, Ph.D.</a></h3><p>Associate Professor, Microbiology</p></div></div>
<table><tr><th>Name</th><th>Title</th><th>Email</th></tr>
<tr><td>Sara Ahmadi</td><td>Dean, Division of Natural Sciences</td><td><a href="mailto:sahmadi@example.edu">sahmadi@example.edu</a></td></tr>
<tr><td>Tom Becker</td><td>Administrative Assistant</td><td><a href="mailto:tbecker@example.edu">tbecker@example.edu</a></td></tr></table>
<ul><li>Laila Noori, Adjunct Faculty Coordinator — lnoori [at] example [dot] edu</li><li>Office Hours: Monday 9-11</li></ul>
<footer>Example Valley College · 123 Example Road</footer>
</body></html>`;

describe('department page contacts', () => {
  it('reads each person with title, role and e-mail, chairs first, and skips offices', () => {
    const r = readDepartmentPage(page, 'https://www.example.edu/biology/faculty');
    expect(r.institution).toBe('Example Valley College');
    expect(r.department).toBe('Department of Biology');
    const byName = Object.fromEntries(r.contacts.map((c) => [c.name, c]));
    expect(Object.keys(byName).sort()).toEqual(['Dr. Jane Q. Rivera', 'Laila Noori', 'Michael Chen, Ph.D.', 'Sara Ahmadi', 'Tom Becker']);
    expect(byName['Dr. Jane Q. Rivera']).toMatchObject({ role: 'chair', email: 'jrivera@example.edu', title: 'Professor and Department Chair' });
    expect(byName['Michael Chen, Ph.D.']).toMatchObject({ role: 'faculty', email: 'mchen@example.edu' });
    expect(byName['Sara Ahmadi']).toMatchObject({ role: 'dean', email: 'sahmadi@example.edu' });
    expect(byName['Tom Becker']).toMatchObject({ role: 'staff' });
    expect(byName['Laila Noori']).toMatchObject({ role: 'coordinator', email: 'lnoori@example.edu' });
    expect(r.contacts[0].role).toBe('chair');
    expect(r.contacts.some((c) => c.email === 'biology@example.edu' || c.email === 'webmaster@example.edu')).toBe(false);
  });

  it('tells names from labels', () => {
    for (const n of ['Jane Rivera', 'Dr. Jane Q. Rivera', 'Michael Chen, Ph.D.', 'Ana Lucia Torres-Ramos']) expect([n, isPersonName(n)]).toEqual([n, true]);
    for (const n of ['Biology Department', 'Office Hours', 'Department Chair', 'Natural Sciences', 'Contact Us']) expect([n, isPersonName(n)]).toEqual([n, false]);
    expect(deobfuscateEmail('jrivera [at] example [dot] edu')).toBe('jrivera@example.edu');
    expect(deobfuscateEmail('jrivera (at) example.edu')).toBe('jrivera@example.edu');
  });

  it('finds nobody on a page without people', () => {
    expect(readDepartmentPage('<html><body><h1>Biology</h1><p>Our programs prepare students for careers in health.</p></body></html>').contacts).toEqual([]);
  });
});
