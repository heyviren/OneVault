import { describe, expect, it } from 'vitest';
import { birthdaysOn, catchUpDay, findDuplicates, isPerson, lastContact, makePerson, mergePeople, nextBirthday, onlyNew, parseVcf, toVcf, type PersonEntry } from '../people';
import { mergeVaults } from '../merge';
import { emptyVault } from '../vault';

const person = (title: string, fields: Record<string, string> = {}, more: Partial<PersonEntry> = {}): PersonEntry => ({ ...makePerson({ title, fields }), createdAt: new Date('2027-01-31T10:00:00').getTime(), ...more });
const met = (day: string, kind: 'met' | 'note' = 'met') => ({ id: day + kind, day, kind, text: '' });

describe('keeping in touch', () => {
  it('counts from the last contact, or from when the person was added', () => {
    expect(catchUpDay(person('A'))).toBeNull();
    expect(catchUpDay(person('A', { every: 'Never' }))).toBeNull();
    expect(catchUpDay(person('A', { every: 'Every week' }))).toBe('2027-02-07');
    expect(catchUpDay(person('A', { every: 'Every month' }))).toBe('2027-02-28');
    const p = person('A', { every: 'Every 3 months' }, { moments: [met('2027-03-05'), met('2027-02-01'), met('2027-06-01', 'note')] });
    expect(lastContact(p)).toBe('2027-03-05');
    expect(catchUpDay(p)).toBe('2027-06-05');
    expect(catchUpDay({ ...p, fields: { ...p.fields, later: '2027-06-20' } })).toBe('2027-06-20');
  });
});

describe('birthdays', () => {
  it('finds the next one and the age', () => {
    expect(nextBirthday('1990-03-05', '2027-03-05')).toEqual({ day: '2027-03-05', age: 37 });
    expect(nextBirthday('1990-03-05', '2027-03-06')).toEqual({ day: '2028-03-05', age: 38 });
    expect(nextBirthday('1604-12-31', '2027-01-01')).toEqual({ day: '2027-12-31', age: null });
    expect(nextBirthday('2000-02-29', '2027-02-01')?.day).toBe('2027-02-28');
    expect(nextBirthday('2000-02-29', '2028-02-01')?.day).toBe('2028-02-29');
    expect(nextBirthday('', '2027-01-01')).toBeNull();
  });
  it('shows on that day every year, but not before the person was born', () => {
    const p = person('A', { birthday: '2020-05-01' });
    expect(birthdaysOn([p], '2027-05-01')).toHaveLength(1);
    expect(birthdaysOn([p], '2027-05-02')).toHaveLength(0);
    expect(birthdaysOn([p], '2019-05-01')).toHaveLength(0);
  });
});

describe('contact files', () => {
  it('reads an iPhone export', () => {
    const [p, q] = parseVcf('BEGIN:VCARD\r\nVERSION:3.0\r\nN:Sharma;Priya;;Dr;\r\nFN:Dr Priya Sharma\r\nORG:Acme\\, Inc;Design;\r\nTITLE:Lead\r\nTEL;type=CELL;type=pref:+91 98765 43210\r\nTEL;type=HOME:022 555 0100\r\nitem1.EMAIL;type=INTERNET:priya@example.test\r\nBDAY;X-APPLE-OMIT-YEAR=1604:1604-03-05\r\nitem2.ADR;type=HOME:;;1 Long\r\n  Road\\nFlat 2;Pune;;411001;India\r\nNOTE:Likes tea\\; not coffee\r\nCATEGORIES:Friends,Work\r\nPHOTO;ENCODING=b;TYPE=JPEG:/9j/4AAQ\r\n SkZJRg==\r\nEND:VCARD\r\nBEGIN:VCARD\r\nN:;;;;\r\nORG:Only Company;\r\nEND:VCARD\r\n');
    expect(p.title).toBe('Dr Priya Sharma');
    expect(p.fields).toEqual({ company: 'Acme, Inc, Design', role: 'Lead', phone: '+91 98765 43210', email: 'priya@example.test', birthday: '1604-03-05', address: '1 Long Road, Flat 2, Pune, 411001, India' });
    expect(p.customFields.map((f) => [f.label, f.value])).toEqual([['Phone', '022 555 0100']]);
    expect(p.notes).toBe('Likes tea; not coffee');
    expect(p.tags).toEqual(['Friends', 'Work']);
    expect(q.title).toBe('Only Company');
    expect(isPerson(p)).toBe(true);
  });
  it('reads an older Android export with encoded names', () => {
    const [p] = parseVcf('BEGIN:VCARD\nVERSION:2.1\nN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:=E0=A4=85;=C3=89lo=\n=C3=AFse;;;\nTEL;CELL:12345678\nBDAY:--0229\nEND:VCARD');
    expect(p.title).toBe('Éloïse अ');
    expect(p.fields.birthday).toBe('1604-02-29');
  });
  it('ignores damaged files and wrong dates', () => {
    expect(parseVcf('hello')).toEqual([]);
    expect(parseVcf('BEGIN:VCARD\nFN:X')).toEqual([]);
    expect(parseVcf('BEGIN:VCARD\nFN:X\nBDAY:1990-02-31\nEND:VCARD')[0].fields).toEqual({});
  });
  it('writes a card without anything private, and reads it back', () => {
    const p = person('Ravi, Jr Kumar', { phone: '+911234567890', company: 'A;B', every: 'Every week', met: 'At a secret club', birthday: '1990-01-01' }, { notes: 'secret note', tags: ['VIP'], moments: [{ ...met('2027-01-01'), text: 'secret talk' }] });
    const text = toVcf(p);
    expect(text).not.toMatch(/secret|VIP|1990|week/);
    expect(parseVcf(text)[0]).toMatchObject({ title: 'Ravi, Jr Kumar', fields: { phone: '+911234567890', company: 'A;B' } });
  });
});

describe('duplicates', () => {
  const a = person('Priya Sharma', { phone: '+91 98765 43210', every: 'Never' }, { moments: [met('2027-01-01')], notes: 'one', tags: ['Work'] });
  const b = person('Priya S', { phone: '098765 43210', email: 'p@example.test', company: 'Acme', every: 'Every month' }, { moments: [met('2027-02-01')], notes: 'two', tags: ['work', 'Friends'], favorite: true });
  it('matches the same number, email or full name', () => {
    expect(findDuplicates([a, b, person('Mum'), person('mum')])).toEqual([[a, b]]);
    expect(findDuplicates([person('X', { email: 'Q@x.test' }), person('Y', { email: 'q@x.test' })])).toHaveLength(1);
    expect(findDuplicates([person('X', { phone: '100' }), person('Y', { phone: '100' })])).toHaveLength(0);
    expect(findDuplicates([{ ...a, fields: { ...a.fields, apart: b.id } }, b])).toHaveLength(0);
  });
  it('merges without losing anything', () => {
    const m = mergePeople(a, b);
    expect(m.id).toBe(a.id);
    expect(m.fields).toMatchObject({ phone: '+91 98765 43210', email: 'p@example.test', company: 'Acme', every: 'Every month' });
    expect(m.moments).toHaveLength(2);
    expect(m.notes).toBe('one\n\ntwo');
    expect(m.tags).toEqual(['Work', 'Friends']);
    expect(m.favorite).toBe(true);
    expect(m.customFields.map((f) => f.value)).toEqual(['Priya S']);
    expect(mergePeople(a, { ...b, fields: { phone: '+1 555 123 4567' } }).customFields.map((f) => [f.label, f.value])).toContainEqual(['Phone', '+1 555 123 4567']);
  });
  it('skips people already saved, and sync keeps the timeline', () => {
    expect(onlyNew([a, person('New')], [a]).map((p) => p.title)).toEqual(['New']);
    const v = mergeVaults({ ...emptyVault(), entries: [a] }, emptyVault());
    expect((v.entries[0] as PersonEntry).moments).toHaveLength(1);
  });
});
