import { describe, expect, it } from 'vitest';
import {
  canContact,
  contactRoleOf,
  followUpsDue,
  isDoNotContact,
  letterAsPlainText,
  mailtoLink,
  parseNetworking,
  salutationFor,
  type AcademicContact,
  type NetworkingState,
} from '../academic/networking.js';

// Made-up people and colleges.
const today = new Date('2026-12-03T12:00:00Z');
const daysAgo = (n: number) => new Date(today.getTime() - n * 86_400_000).toISOString();
const person = (over: Partial<AcademicContact>): AcademicContact => ({
  id: over.id ?? 'c1',
  name: 'Jane Rivera',
  role: 'chair',
  institution: 'Example Valley College',
  status: 'to_contact',
  followUps: 0,
  ...over,
});

describe('academic networking rules', () => {
  it('reads roles from titles', () => {
    expect(contactRoleOf('Professor and Department Chair')).toBe('chair');
    expect(contactRoleOf('Dean, Division of Natural Sciences')).toBe('dean');
    expect(contactRoleOf('Adjunct Faculty Coordinator')).toBe('coordinator');
    expect(contactRoleOf('Administrative Assistant')).toBe('staff');
    expect(contactRoleOf('Associate Professor of Microbiology')).toBe('faculty');
    expect(contactRoleOf("Dean's List Honoree")).toBe('other');
    expect(contactRoleOf('')).toBe('other');
  });

  it('keeps to a few people per college in a term', () => {
    const state: NetworkingState = {
      contacts: [
        person({ id: 'a', status: 'sent', sentAt: daysAgo(10) }),
        person({ id: 'b', name: 'Sara Ahmadi', role: 'dean', status: 'sent', sentAt: daysAgo(30) }),
        person({ id: 'c', name: 'Tom Becker', role: 'coordinator' }),
        person({ id: 'd', name: 'Ana Torres', institution: 'Example Coast College' }),
      ],
      doNotContact: [],
    };
    expect(canContact(state.contacts[2], state, today)).toEqual({ ok: false, block: 'institution_limit' });
    expect(canContact(state.contacts[3], state, today)).toEqual({ ok: true });
    // An old letter no longer counts.
    const later = { ...state, contacts: state.contacts.map((c) => (c.id === 'b' ? { ...c, sentAt: daysAgo(200) } : c)) };
    expect(canContact(later.contacts[2], later, today).ok).toBe(true);
  });

  it('allows one follow-up after two weeks, and none after a reply', () => {
    const sent = person({ status: 'sent', sentAt: daysAgo(5) });
    const state: NetworkingState = { contacts: [sent], doNotContact: [] };
    expect(canContact(sent, state, today)).toEqual({ ok: false, block: 'follow_up_wait', waitDays: 9 });
    const due = { ...sent, sentAt: daysAgo(15) };
    expect(canContact(due, { contacts: [due], doNotContact: [] }, today)).toEqual({ ok: true, followUp: true });
    expect(followUpsDue({ contacts: [due], doNotContact: [] }, today).map((f) => f.id)).toEqual(['c1']);
    const done = { ...due, followUps: 1, lastFollowUpAt: daysAgo(1) };
    expect(canContact(done, { contacts: [done], doNotContact: [] }, today).block).toBe('follow_up_done');
    expect(canContact(person({ status: 'replied' }), state, today).block).toBe('replied');
  });

  it('never contacts anyone on the do-not-contact list', () => {
    const c = person({ email: 'jrivera@cs.example.edu' });
    expect(isDoNotContact(c, ['jrivera@cs.example.edu'])).toBe(true);
    expect(isDoNotContact(c, ['example.edu'])).toBe(true);
    expect(isDoNotContact(c, ['@cs.example.edu'])).toBe(true);
    expect(isDoNotContact(c, ['Example Valley College'])).toBe(true);
    expect(isDoNotContact(c, ['other.edu', 'someone@example.edu'])).toBe(false);
    expect(canContact(c, { contacts: [c], doNotContact: ['example.edu'] }, today).block).toBe('do_not_contact');
  });

  it('greets people as the page names them and writes e-mail links', () => {
    expect(salutationFor({ name: 'Dr. Jane Q. Rivera', role: 'chair' })).toBe('Dear Dr. Rivera,');
    expect(salutationFor({ name: 'Michael Chen, Ph.D.', role: 'faculty' })).toBe('Dear Dr. Chen,');
    expect(salutationFor({ name: 'Sara Ahmadi', title: 'Professor of Biology', role: 'chair' })).toBe('Dear Professor Ahmadi,');
    expect(salutationFor({ name: 'Tom Becker', title: 'Coordinator', role: 'coordinator' })).toBe('Dear Tom Becker,');
    const short = mailtoLink('jrivera@example.edu', 'Adjunct biology', 'Hello & thanks');
    expect(short).toEqual({ href: 'mailto:jrivera@example.edu?subject=Adjunct%20biology&body=Hello%20%26%20thanks', bodyIncluded: true });
    expect(mailtoLink('a@example.edu', 's', 'x'.repeat(3000))?.bodyIncluded).toBe(false);
    expect(mailtoLink('a@example.edu,b@example.edu', 's', 'x')).toBeNull();
    expect(mailtoLink('a@example.edu?bcc=x@example.com', 's', 'x')).toBeNull();
    expect(letterAsPlainText('# Letter\n\n**Dear** Dr. Rivera,\n\n\n\nThanks')).toBe('Letter\n\nDear Dr. Rivera,\n\nThanks');
  });

  it('reads a stored state and drops broken entries', () => {
    const s = parseNetworking(JSON.stringify({ contacts: [{ id: 'x', name: 'Jane Rivera', institution: 'Example College' }, { id: 'y' }], doNotContact: ['example.edu', 3, ''] }));
    expect(s.contacts.map((c) => c.id)).toEqual(['x']);
    expect(s.contacts[0]).toMatchObject({ role: 'other', status: 'to_contact', followUps: 0 });
    expect(s.doNotContact).toEqual(['example.edu']);
    expect(parseNetworking('not json')).toEqual({ contacts: [], doNotContact: [] });
  });
});
