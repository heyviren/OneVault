import { describe, expect, it } from 'vitest';
import { parseInline, parseMarkdown, plainText, sumOf } from '../markdown';
import { applyEdit, continueList, insertBlock, removeTicked, styleLines, tickedToBottom, untickAll, wrap } from '../noteEdit';
import { editNote, groupByDate, linksTo, parseMarkdownFile, preview } from '../notes';
import { openSealedShare, parseShareUrl, sealShare, shareable, shareUrl } from '../share';
import { duplicateEntry, prepareForSave } from '../entries';
import { emptyEntry, type LoginEntry, type NoteEntry } from '../types';
import { newSession, openWithSession, sealVault } from '../vault';

const note = (x: Partial<NoteEntry> = {}): NoteEntry => ({ ...(emptyEntry('note') as NoteEntry), title: 'T', notes: 'one', updatedAt: 1000, ...x });

describe('markdown', () => {
  it('nests headings and groups lists', () => {
    const [a, b] = parseMarkdown('# A\ntext\n## B\n- x\n- [x] y\n  1. z\n# C');
    expect(a).toMatchObject({ kind: 'section', title: 'A', blocks: [{ kind: 'text' }, { kind: 'section', title: 'B', blocks: [{ kind: 'list', rows: [{ marker: '•' }, { checked: true, line: 4 }, { marker: '1.', indent: 1 }] }] }] });
    expect(b).toMatchObject({ title: 'C', line: 6 });
  });
  it('reads tables and code', () => {
    expect(parseMarkdown('| a | b |\n| --- | --- |\n| 1 | 2 |\nend')).toMatchObject([{ kind: 'table', head: ['a', 'b'], rows: [['1', '2']] }, { kind: 'text', text: 'end' }]);
    expect(parseMarkdown('```\n# not a heading\n- [ ] no\n```\nx')).toMatchObject([{ kind: 'code', text: '# not a heading\n- [ ] no' }, { kind: 'text' }]);
    expect(parseMarkdown('```\nunclosed')).toMatchObject([{ kind: 'code', text: 'unclosed' }]);
  });
  it('formats text but leaves words, sums and exact text alone', () => {
    expect(parseInline('a **b *c*** ==d==')).toMatchObject(['a ', { kind: 'bold' }, expect.anything(), { kind: 'mark', parts: ['d'] }].filter(Boolean));
    for (const s of ['snake_case_name', '2*3*4', 'pa$$*word', '* * *', '**', '====']) expect(parseInline(s).filter((p) => typeof p !== 'string')).toEqual([]);
    expect(parseInline('`**x**`')).toEqual([{ kind: 'code', text: '**x**' }]);
  });
  it('only links to web pages and notes', () => {
    expect(parseInline('[x](javascript:alert(1))').every((p) => typeof p === 'string')).toBe(true);
    expect(parseInline('[x](https://a.test) [y](note:ab-1)')).toEqual([{ kind: 'link', href: 'https://a.test', text: 'x' }, ' ', { kind: 'note', id: 'ab-1', text: 'y' }]);
  });
  it('stays fast on hostile text', () => {
    const start = performance.now();
    for (const s of ['*a', '[', '_a ', '**a', '`', '| - ', '~~a']) parseMarkdown(s.repeat(3000)).forEach((b) => 'text' in b && parseInline(b.text));
    expect(performance.now() - start).toBeLessThan(3000);
  });
  it('makes previews', () => expect(plainText('- [ ] **buy** [milk](https://x.test)')).toBe('buy milk'));
  it('answers sums and nothing else', () => {
    expect([sumOf('120 + 45 * 2 ='), sumOf('(1+2)×3='), sumOf('1,000 - 1 ='), sumOf('0.1+0.2='), sumOf('-2 + 5=')]).toEqual(['210', '9', (999).toLocaleString(), (0.3).toLocaleString(), '3']);
    for (const s of ['dGVzdA==', '123=', '1/0=', '2+=', '(1+2=', '1.2.3+4=', 'a+1=', '1+1']) expect(sumOf(s)).toBeNull();
  });
});

describe('editing tools', () => {
  it('adds and removes marks', () => {
    const on = wrap('say hi', 4, 6, '**');
    const text = applyEdit('say hi', on);
    expect(text).toBe('say **hi**');
    expect(applyEdit(text, wrap(text, on.from, on.to, '**'))).toBe('say hi');
  });
  it('turns lines into lists and back', () => {
    const run = (t: string, style: Parameters<typeof styleLines>[3]) => applyEdit(t, styleLines(t, 0, t.length, style));
    expect(run('a\nb', 'check')).toBe('- [ ] a\n- [ ] b');
    expect(run('- [ ] a\n- [ ] b', 'number')).toBe('1. a\n2. b');
    expect(run('- a', 'bullet')).toBe('a');
    expect(['a', '# a', '## a', '### a'].map((t) => run(t, 'heading'))).toEqual(['# a', '## a', '### a', 'a']);
  });
  it('continues and ends lists', () => {
    const enter = (t: string) => { const e = continueList(t, t.length); return e && applyEdit(t, e); };
    expect(enter('- [x] a')).toBe('- [x] a\n- [ ] ');
    expect(enter('9. a')).toBe('9. a\n10. ');
    expect(enter('- a\n- ')).toBe('- a\n');
    expect(enter('text')).toBeNull();
  });
  it('puts blocks on their own lines', () => expect(applyEdit('ab', insertBlock('ab', 1, '---'))).toBe('a\n---\nb'));
  it('tidies checklists one list at a time', () => {
    const t = '- [x] a\n- [ ] b\ntext\n- [x] c\n- [ ] d';
    expect(tickedToBottom(t)).toBe('- [ ] b\n- [x] a\ntext\n- [ ] d\n- [x] c');
    expect(untickAll(t)).not.toContain('[x]');
    expect(removeTicked(t)).toBe('- [ ] b\ntext\n- [ ] d');
  });
});

describe('saving notes', () => {
  const base = { title: 'T', notes: 'one' };
  it('keeps the earlier text once per editing session', () => {
    const a = editNote(note(), { title: 'T', notes: 'two' }, base, true, 2000);
    expect(a.versions).toMatchObject([{ notes: 'one', savedAt: 1000 }]);
    const b = editNote(a, { title: 'T', notes: 'three' }, { title: 'T', notes: 'two' }, false, 3000);
    expect(b.versions).toHaveLength(1);
    expect(editNote(b, { title: 'T', notes: 'four' }, { title: 'T', notes: 'three' }, false, 3000 + 11 * 60_000).versions?.map((v) => v.notes)).toEqual(['three', 'one']);
  });
  it('never loses a change made elsewhere, and does not undo it when nothing was typed', () => {
    const changed = note({ notes: 'from Claude', updatedAt: 9000 });
    expect(editNote(changed, base, base, true, 2000)).toBe(changed);
    const saved = editNote(changed, { title: 'T', notes: 'mine' }, base, false, 2000);
    expect(saved).toMatchObject({ notes: 'mine', updatedAt: 9001, versions: [{ notes: 'from Claude' }] });
  });
  it('limits how much history is kept', () => {
    let n = note();
    for (let i = 0; i < 40; i++) n = editNote(n, { title: 'T', notes: `${i}`.repeat(20_000) }, { title: 'T', notes: n.notes }, true, 2000 + i);
    expect(n.versions!.length).toBeLessThanOrEqual(20);
    expect(n.versions!.reduce((s, v) => s + v.notes.length, 0)).toBeLessThanOrEqual(100_000);
  });
  it('names an untitled note after its first line', () => expect(editNote(note({ title: '', notes: '' }), { title: '', notes: '\n## Shopping\nx' }, { title: '', notes: '' }, true).title).toBe('Shopping'));
  it('keeps history in the full editor, and not in copies', () => {
    const old = note();
    const saved = prepareForSave({ ...old, notes: 'two' }, old) as NoteEntry;
    expect(saved.versions).toHaveLength(1);
    expect(duplicateEntry({ ...saved, shares: [{ id: 'x', createdAt: 1 }] })).toMatchObject({ versions: undefined, shares: undefined });
  });
  it('shows notes from before formatting exactly as they were', async () => {
    const s = await newSession('pw');
    const { rich: _r, folder: _f, ...old } = note({ notes: '*secret*' });
    const back = await openWithSession(s, await sealVault(s, { entries: [old as NoteEntry, note()], settings: { autoLockMinutes: 5, clipboardClearSeconds: 30 }, deleted: {} }));
    expect(back.entries).toMatchObject([{ rich: false, folder: '' }, { rich: true }]);
  });
});

describe('note lists', () => {
  it('groups by date', () => {
    const now = new Date(2026, 11, 22, 12);
    const t = (m: number, d: number, y = 2026) => new Date(y, m, d, 9).getTime();
    expect(groupByDate([t(11, 22), t(11, 21), t(11, 20), t(11, 1), t(5, 1), t(5, 1, 2024)], (x) => x, now).map((g) => g.items.length)).toEqual([1, 1, 1, 1, 1, 1]);
  });
  it('previews without leaking hidden notes', () => {
    expect(preview(note({ notes: 'T\n# Big **news**' }))).toBe('Big news');
    expect(preview(note({ notes: 'a\nfind me' }), 'FIND')).toBe('find me');
    expect(preview(note({ concealed: true }))).toBe('Hidden note');
  });
  it('finds links to a note', () => expect(linksTo([note({ id: 'a', notes: '[b](note:b)' }), note({ id: 'c' })], 'b').map((n) => n.id)).toEqual(['a']));
  it('imports files', () => {
    expect(parseMarkdownFile('x.md', '\uFEFF# Trip\r\n\r\nGoa\r\n')).toMatchObject({ title: 'Trip', notes: 'Goa', rich: true });
    expect(parseMarkdownFile('keys.txt', '*a*')).toMatchObject({ title: 'keys', notes: '*a*', rich: false });
  });
});

describe('share links', () => {
  const item = { title: 'Wi-Fi', fields: [{ label: 'Password', value: 'hunter2', secret: true }], notes: '', rich: false };
  it('open with the link alone', async () => {
    const { link, payload } = await sealShare(item);
    expect(JSON.stringify(payload)).not.toContain('hunter2');
    const parsed = parseShareUrl(new URL(shareUrl('https://x.test', link)).hash)!;
    expect(parsed).toEqual(link);
    expect(await openSealedShare(parsed, payload)).toEqual(item);
    await expect(openSealedShare({ ...link, key: (await sealShare(item)).link.key }, payload)).rejects.toThrow();
  });
  it('need the password too when there is one', async () => {
    const { link, payload } = await sealShare(item, 'mango');
    expect(parseShareUrl(new URL(shareUrl('https://x.test', link)).hash)).toMatchObject({ needsPassword: true });
    await expect(openSealedShare(link, payload)).rejects.toThrow();
    expect(await openSealedShare(link, payload, 'mango')).toEqual(item);
  });
  it('never offer two-factor keys or old passwords', () => {
    const login = { ...(emptyEntry('login') as LoginEntry), username: 'u', password: 'now', totp: 'TOTPKEY', history: [{ password: 'OLD', replacedAt: 1 }] };
    expect(shareable(login).map((f) => f.value)).toEqual(['u', 'now']);
  });
});
