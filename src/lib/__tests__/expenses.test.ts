import { describe, expect, it } from 'vitest';
import { cleanExpense, maskNumbers, type NewExpense } from '../expenseData';
import { chooseCategory, expensesFromCsv, expensesToCsv, isExpense, liveExpenses, makeExpense, monthReport, parseAmount, possibleRepeats, receiveDrops, repeatingPayments, withoutRepeats, type ExpenseEntry } from '../expenses';
import { mergeVaults } from '../merge';
import { DEFAULT_SETTINGS, emptyEntry, type VaultData } from '../types';
import { newSession, openWithSession, sealVault } from '../vault';

const x = (merchant: string, amount: number, day: string, more: Partial<NewExpense> = {}): NewExpense => ({ merchant, amount, day, currency: 'INR', kind: 'expense', ...more });
const e = (...a: Parameters<typeof x>) => makeExpense(x(...a), undefined, 1000);
const vault = (entries: VaultData['entries'] = [], more: Partial<VaultData> = {}): VaultData => ({ entries, settings: { ...DEFAULT_SETTINGS }, deleted: {}, ...more });
const drop = (id: string, ...expenses: unknown[]) => ({ id, note: { title: 'Expenses', body: '', from: 'Claude', expenses } });

describe('expenses from outside', () => {
  it('refuses nonsense', () => {
    for (const bad of [null, 'x', {}, { ...x('A', -5, '2026-12-01') }, x('A', NaN, '2026-12-01'), x('A', 5, '2026-02-30'), x('A', 5, '2026-12-01', { currency: '<b>' })]) expect(cleanExpense(bad)).toBeNull();
    expect(cleanExpense({ ...x('A', 5, '2026-12-01'), kind: 'constructor' })?.kind).toBe('expense');
  });
  it('cuts card numbers to four digits', () => {
    expect(maskNumbers('HDFC 4111 1111 1111 1234')).toBe('HDFC ••1234');
    expect(maskNumbers('HDFC card 1234')).toBe('HDFC card 1234');
  });
});

describe('receiveDrops', () => {
  it('adds expenses, once', () => {
    const d = drop('d1', x('Swiggy', 450, '2026-12-20', { ref: 'r1' }), x('Uber', 200, '2026-12-20', { ref: 'r2' }));
    const once = receiveDrops(vault(), [d]);
    expect(once.entries.map((i) => [i.id, i.title])).toEqual([['d1', 'Swiggy'], ['d1-1', 'Uber']]);
    expect(receiveDrops(once, [d])).toBe(once);
  });
  it('leaves out a payment sent again, even one in the trash, and marks the delivery as collected', () => {
    const first = receiveDrops(vault(), [drop('d1', x('Swiggy', 450, '2026-12-20', { ref: 'r1' }))]);
    first.entries[0].deletedAt = 5;
    const again = receiveDrops(first, [drop('d2', x('Swiggy', 450, '2026-12-20', { ref: 'r1' }), x('Uber', 90, '2026-12-21', { ref: 'r3' }))]);
    expect(again.entries.map((i) => i.id)).toEqual(['d1', 'd2-1']);
    expect('d2' in again.deleted).toBe(true);
    const merged = mergeVaults(again, first);
    expect(merged.entries).toHaveLength(2);
  });
  it('keeps two devices that collect at once in step', () => {
    const d = drop('d1', x('Swiggy', 450, '2026-12-20', { ref: 'r1' }));
    expect(mergeVaults(receiveDrops(vault(), [d], 1), receiveDrops(vault(), [d], 2)).entries).toHaveLength(1);
  });
  it('still turns notes into notes, and collects a delivery with nothing usable', () => {
    const next = receiveDrops(vault(), [{ id: 'n', note: { title: 'Hi', body: 'x', from: 'C' } }, { id: 'q', note: null }, drop('bad', { amount: 'lots' })]);
    expect(next.entries.map((i) => i.type)).toEqual(['note', 'note']);
    expect('bad' in next.deleted).toBe(true);
  });
  it('waits when the vault has no room', () => {
    const big = { ...emptyEntry('note'), notes: 'x'.repeat(3_000_001) };
    const full = vault([big]);
    expect(receiveDrops(full, [drop('d1', x('A', 5, '2026-12-01'))])).toBe(full);
  });
});

describe('repeats', () => {
  it('marks a bank alert and a receipt for one payment, but not different payments', () => {
    const bank = e('SWIGGY BANGALORE', 450, '2026-12-20', { ref: 'bank' });
    const [receipt, other] = withoutRepeats([e('Swiggy', 450, '2026-12-21', { ref: 'mail' }), e('Zomato', 450, '2026-12-20')], [bank]);
    expect(receipt.fields.twin).toBe(bank.id);
    expect(other.fields.twin).toBeUndefined();
    expect(possibleRepeats([bank, receipt, other])).toEqual([[bank, receipt]]);
  });
  it('keeps equal rows from one statement', () => {
    const rides = withoutRepeats([e('Metro', 20, '2026-12-20', { ref: 's' }), e('Metro', 20, '2026-12-20', { ref: 's' })], []);
    expect(rides).toHaveLength(2);
    expect(rides[1].fields.twin).toBe(rides[0].id);
  });
});

describe('reports', () => {
  it('adds up exactly, and leaves out income, transfers and other currencies', () => {
    const all = [e('A', 0.1, '2026-12-01'), e('A', 0.2, '2026-12-02'), e('B', 100, '2026-12-02', { category: 'Food' }), e('B', 40, '2026-12-03', { kind: 'refund', category: 'Food' }),
      e('Job', 5000, '2026-12-01', { kind: 'income' }), e('Card bill', 999, '2026-12-05', { kind: 'transfer' }), e('US', 7, '2026-12-01', { currency: 'USD' }), e('A', 50, '2026-11-10'), e('A', 70, '2026-11-20')];
    const r = monthReport(all, '2026-12', 'INR', { currency: 'INR', budget: 10000, budgets: { Food: 5000, Travel: 100 } }, '2026-12-10');
    expect([r.spent, r.income, r.before, r.daysLeft, r.forecast]).toEqual([6030, 500000, 5000, 22, 18693]);
    expect(r.categories).toEqual([{ name: 'Food', spent: 6000, budget: 5000 }, { name: 'Other', spent: 30, budget: 0 }, { name: 'Travel', spent: 0, budget: 100 }]);
    expect(monthReport(all, '2026-11', 'INR', undefined, '2026-12-10').spent).toBe(12000);
  });
  it('compares a whole month on its last day', () => {
    expect(monthReport([e('A', 5, '2026-01-31')], '2026-02', 'INR', undefined, '2026-02-28').before).toBe(500);
  });
  it('finds payments that repeat', () => {
    const list = ['2026-10-05', '2026-11-05', '2026-12-05'].map((d) => e('Netflix 123', 199, d));
    const noise = ['2026-10-05', '2026-11-05', '2026-12-05'].map((d, i) => e('Swiggy', 100 + i * 200, d));
    expect(repeatingPayments([...list, ...noise], '2026-12-20')).toMatchObject([{ title: 'Netflix 123', cycle: 'Every month', next: '2027-01-05', amount: 19900 }]);
    const sub = { ...emptyEntry('record'), kind: 'subscription', title: 'Netflix' } as ExpenseEntry;
    expect(repeatingPayments([...list, sub], '2026-12-20')).toEqual([]);
    expect(repeatingPayments(list, '2027-03-01')).toEqual([]);
    expect(repeatingPayments(list, '2027-01-20')).toMatchObject([{ next: '2027-02-05' }]);
  });
});

describe('categories', () => {
  it("puts the user's rule first", () => {
    expect(chooseCategory('SWIGGY*123', 'Shopping', { rules: { swiggy: 'Work' } })).toBe('Work');
    expect(chooseCategory('Swiggy Instamart', undefined, undefined)).toBe('Groceries');
    expect(chooseCategory('constructor', undefined, { rules: {} })).toBe('Other');
  });
});

describe('statements', () => {
  it('reads amounts', () => {
    expect(['1,234.50', '₹450', '1.234,50', '-20', '(20)', '1,00,000', 'abc', ''].map(parseAmount)).toEqual([1234.5, 450, 1234.5, -20, -20, 100000, null, null]);
    expect(parseAmount('Rs. 99.5')).toBe(99.5);
  });
  it('reads an Indian bank statement with details above the table', () => {
    const csv = 'Account,XX1234\nDate,Narration,Chq/Ref No,Withdrawal Amt.,Deposit Amt.,Closing Balance\n20/12/26,UPI-SWIGGY,777,450.00,,1000\n21/12/26,SALARY,778,,"50,000.00",51000\n,Total,,450,50000,\n';
    const r = expensesFromCsv(csv, 'INR');
    expect(r.found.map((f) => [f.day, f.merchant, f.amount, f.kind, f.ref])).toEqual([['2026-12-20', 'UPI-SWIGGY', 450, 'expense', '777'], ['2026-12-21', 'SALARY', 50000, 'income', '778']]);
    expect([r.skipped, r.monthFirst, r.unsure]).toEqual([1, false, false]);
  });
  it('works out US dates and signed amounts', () => {
    const r = expensesFromCsv('Date,Description,Amount\n12/20/2026,Shop,-5.25\n12/21/2026,Pay,100', 'USD');
    expect(r.found.map((f) => [f.day, f.amount, f.kind])).toEqual([['2026-12-20', 5.25, 'expense'], ['2026-12-21', 100, 'income']]);
    expect(expensesFromCsv('Date,Description,Amount\n05/06/2026,Shop,5', 'USD').unsure).toBe(true);
    expect(expensesFromCsv('Date,Description,Amount\n05-Jun-2026,Shop,5', 'USD').found[0].day).toBe('2026-06-05');
    expect(() => expensesFromCsv('a,b\n1,2', 'USD')).toThrow();
  });
  it('exports safely and reads its own export back', () => {
    const list = [e('=HYPERLINK("x")', 5, '2026-12-01'), e('Shop, "A"', 7, '2026-12-02', { kind: 'refund', category: 'Food', account: 'HDFC 1234' })];
    const csv = expensesToCsv(list);
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(expensesFromCsv(csv, 'USD').found[1]).toMatchObject({ merchant: 'Shop, "A"', amount: 7, kind: 'refund', category: 'Food', currency: 'INR' });
  });
});

describe('storage', () => {
  it('comes back whole after being stored without its empty parts', async () => {
    const session = await newSession('master-pass-111');
    const data = vault([e('Swiggy', 450, '2026-12-20')]);
    const back = await openWithSession(session, await sealVault(session, data));
    expect(back.entries).toEqual(data.entries);
    expect(liveExpenses(back.entries).every(isExpense)).toBe(true);
  });
  it('merges budgets apart from other settings', () => {
    const a = vault([], { settings: { ...DEFAULT_SETTINGS, money: { budget: 5 }, moneyAt: 9, updatedAt: 1 } });
    const b = vault([], { settings: { ...DEFAULT_SETTINGS, autoLockMinutes: 60, updatedAt: 5 } });
    expect(mergeVaults(b, a).settings).toMatchObject({ autoLockMinutes: 60, money: { budget: 5 } });
  });
});
